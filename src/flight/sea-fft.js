// The wind's sea as a spectrum (the user's ocean spec; Tessendorf's "Simulating Ocean Water", the JONSWAP spectrum as
// Horvath's "Empirical directional wave spectra for computer graphics" gives it, Acerola's ocean video): the waves the
// wind raises where you are, not a dozen trains but every wave of a 128 × 128 grid of wave numbers at once, each with
// its own height drawn at random about what the spectrum says a wave of that length and heading carries, each running
// at its own speed (ω² = g k tanh(k h), the world's own pull g and the water's depth h), turned into heights, slopes and
// the sideways sway that sharpens the crests (the "chop") by an inverse Fourier transform, a frame at a time.
// - The spectrum: JONSWAP (γ 3.3) round the peak the wind and its fetch give (sea.js windSea: its significant height
//   and peak period), spread about the wind's heading as cos^2s of half the angle off it (s from Mitsuyasu: narrowest at
//   the peak). Its heights are scaled so the grids' waves carry exactly the spectrum's variance: Hs = 4σ.
// - Two grids (cascades): a long one, twelve peak wavelengths across, holding the waves near the peak and longer, and a
//   short one 7.93 times smaller (not a whole number, so the two never repeat together), holding the shorter waves down
//   to a meter or so. Each wave number lives in one of them only.
// - The fields: height, the slopes, the sway (the chop: a point of the surface moves toward the crests, as in Gerstner's
//   waves) and its derivatives (the Jacobian: where it folds, J under the sea's bias, the crest is breaking: foam).
// - Each field's averages over 2 × 2, 4 × 4 ... texels (mip levels), with the slopes' spread each average hides, so a
//   pixel reads the waves at its own size and counts what it can't show as roughness (the glint's width).
// - Foam that lingers: where the surface folded at moments fixed on the mission's clock (every half second), faded by
//   how long ago (e^(−age/3 s)), so a renderer that starts at a moment draws the foam one that flew there does.
// - For the flight (sea.js seaSample): the same sea at any point and moment from the biggest waves of the grids summed
//   directly (no transform a step), with the same chop.
// Everything here is a function of the spectrum's inputs, its seed and the moment: no Math.random. Pure: no DOM.
// Where this approximates: each grid's sway is undone on its own (the long waves don't carry the short ones' foam);
// the slopes and the Jacobians come from the fields by fourth-order differences, not transforms of their own (within
// 4% for the shortest waves the long grid holds; the short grid's shortest waves' slopes are partly lost, and counted
// with the roughness the grids don't hold).
import { hash } from '../render/gfx.js';

const TAU = Math.PI * 2;

// ───────── the transform ─────────
/**
 * A radix-2 complex FFT of N points, in place on separate real and imaginary arrays: the inverse transform (e^{+i},
 * unscaled), so a spectrum F(k) comes out as Σ_k F(k) e^{i k x}. row(): one contiguous row; cols(): every column at
 * once, a pair of rows at a time; fft2(): N × N, rows (only those marked, the rest being zero) then columns.
 */
export function makeFFT(N) {
  const log = Math.round(Math.log2(N));
  if (1 << log !== N) throw new Error('N must be a power of two');
  const rev = new Uint32Array(N);
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < log; b++) r |= ((i >> b) & 1) << (log - 1 - b); rev[i] = r; }
  const wr = new Float64Array(N / 2), wi = new Float64Array(N / 2);
  for (let k = 0; k < N / 2; k++) { wr[k] = Math.cos((TAU * k) / N); wi[k] = Math.sin((TAU * k) / N); }
  function row(re, im, o) {
    for (let i = 0; i < N; i++) {
      const j = rev[i];
      if (j > i) { let t = re[o + i]; re[o + i] = re[o + j]; re[o + j] = t; t = im[o + i]; im[o + i] = im[o + j]; im[o + j] = t; }
    }
    // (the first stage by hand: its twiddle is 1)
    for (let s = o; s < o + N; s += 2) { const ar = re[s], ai = im[s], br = re[s + 1], bi = im[s + 1]; re[s] = ar + br; im[s] = ai + bi; re[s + 1] = ar - br; im[s + 1] = ai - bi; }
    for (let size = 4; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let k = 0, tw = 0; k < half; k++, tw += step) {
        const c = wr[tw], d = wi[tw];
        for (let a = o + k; a < o + N; a += size) {
          const b = a + half, br = re[b], bi = im[b], xr = br * c - bi * d, xi = br * d + bi * c, ar = re[a], ai = im[a];
          re[b] = ar - xr; im[b] = ai - xi; re[a] = ar + xr; im[a] = ai + xi;
        }
      }
    }
  }
  function cols(re, im) {
    for (let i = 0; i < N; i++) {
      const j = rev[i];
      if (j > i) for (let c = 0, a = i * N, b = j * N; c < N; c++, a++, b++) { let t = re[a]; re[a] = re[b]; re[b] = t; t = im[a]; im[a] = im[b]; im[b] = t; }
    }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let k = 0, tw = 0; k < half; k++, tw += step) {
        const c = wr[tw], d = wi[tw];
        for (let s = 0; s < N; s += size) {
          const a0 = (s + k) * N, b0 = a0 + half * N;
          for (let q = 0; q < N; q++) {
            const a = a0 + q, b = b0 + q, br = re[b], bi = im[b], xr = br * c - bi * d, xi = br * d + bi * c, ar = re[a], ai = im[a];
            re[b] = ar - xr; im[b] = ai - xi; re[a] = ar + xr; im[a] = ai + xi;
          }
        }
      }
    }
  }
  return {
    N, row, cols,
    /** N × N in place; rows: which rows hold anything (Uint8Array), or none for all. */
    fft2(re, im, rows) {
      for (let y = 0; y < N; y++) if (!rows || rows[y]) row(re, im, y * N);
      cols(re, im);
    },
  };
}
const fftOf = new Map();
/** A shared transform for N points. */
const fftN = (N) => { let f = fftOf.get(N); if (!f) fftOf.set(N, (f = makeFFT(N))); return f; };

// ───────── the spectrum ─────────
/** JONSWAP's shape at angular frequency w round a peak wp (γ the peak's enhancement): its scale is set by the caller. */
export function jonswapShape(w, wp, gamma = 3.3) {
  if (!(w > 0)) return 0;
  const s = w <= wp ? 0.07 : 0.09, r = Math.exp(-((w - wp) ** 2) / (2 * s * s * wp * wp));
  return w ** -5 * Math.exp(-1.25 * (wp / w) ** 4) * gamma ** r;
}
/** Mitsuyasu's spreading exponent s at w (narrowest, s 10, at the peak; widening away from it either side). */
const spreadS = (w, wp) => (w <= wp ? 10 * (w / wp) ** 5 : 10 * (w / wp) ** -2.5) + 1;
/** The normalizing factor of cos^2s(θ/2) over a turn: Γ(s+1)² 2^(2s−1) / (π Γ(2s+1)), by its logarithm. */
function spreadNorm(s) { return Math.exp(2 * lgamma(s + 1) + (2 * s - 1) * Math.LN2 - Math.log(Math.PI) - lgamma(2 * s + 1)); }
function lgamma(x) { // (Lanczos)
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5, ser = 1.000000000190015;
  tmp -= (x + 0.5) * Math.log(tmp);
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
/** The angular frequency of wave number k (rad/m) in water depth m deep under pull g: ω² = g k tanh(k h). */
export const omegaOf = (k, depth, g) => Math.sqrt(g * k * Math.tanh(Math.min(20, k * depth)));
/** dω/dk (the group speed) for the same. */
function groupSpeed(k, depth, g) {
  const kh = Math.min(20, k * depth), t = Math.tanh(kh), w = Math.sqrt(g * k * t), sech2 = 1 - t * t;
  return (g * t + g * kh * sech2) / (2 * w);
}

/**
 * The sea's loop (s): every wind wave's frequency is a whole number of turns in it (Tessendorf's trick), so the graphics card, which holds a time only to float32, needs only the moment's place
 * in the loop (sea-gfft.js). A wave's speed changes by less than one part in ten thousand from the true one, the longest swell's by under one in fifty. The flight's sums use the same frequencies.
 */
export const SEA_LOOP = 1000;
/** A frequency (rad/s) as a whole number of turns a loop (never none). */
export const loopOmega = (w) => Math.max(1, Math.round((w * SEA_LOOP) / TAU)) * (TAU / SEA_LOOP);
/** How many texels the grids hold along a side. */
export const FFT_N = 128;
/** The ratio of the long grid's side to the short one's (not a whole number: the two never tile together). */
export const CASCADE_RATIO = 7.93;
/** How much the sway sharpens the crests (Tessendorf's λ: 1 would be Gerstner's full chop). */
export const CHOP = 0.85;
/** How many of each grid's biggest waves the flight sums at a point (sea.js seaSample). */
export const PHYS_K = [640, 192];
/** The foam's clock: a moment every FOAM_DT s, the last FOAM_K of them remembered, fading with τ FOAM_TAU s. */
export const FOAM_DT = 0.5, FOAM_K = 10, FOAM_TAU = 3;

/**
 * The wind's sea at a place: { Hs, Tp, U, dir (the way it runs, rad from east on its anchor's plane), g, depth, lamP,
 * cascades: [long, short], sig2 (the slope variance its waves carry), foamK } from a sea state's wind sea ({ Hs, Tp,
 * dir }), the wind U (m/s), the world's pull g, the water's depth (m) for the waves' speeds, a seed, and the share of
 * the sea white with foam (Monahan's, sea.js whitecapCover) the folds are tuned to.
 */
export function makeOcean(ws, U, g, depth, seed, cover = 0) {
  const job = makeOceanGen(ws, U, g, depth, seed, cover);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/**
 * makeOcean as a job (a generator): the same work in the same order, handing the frame back between its parts (each grid drawn, each transform of the foam's tuning), about a
 * millisecond or three at a time instead of 50 to 90 in one go (a sea made as the eye reaches its patch was the spike of the 300 km handoff: docs/perf/cpu-hotspots/). Returns the ocean.
 */
export function* makeOceanGen(ws, U, g, depth, seed, cover = 0) {
  const Hs = ws.Hs, Tp = ws.Tp, wp = TAU / Tp, kp = (wp * wp) / g, lamP = TAU / kp;
  const LB = Math.max(160, Math.min(2400, 12 * lamP)), LA = LB / CASCADE_RATIO;
  // the split between them: the long grid's waves at least six of its texels long
  const kCut = TAU / (6 * (LB / FFT_N));
  const sea = { Hs, Tp, U, dir: ws.dir, g, depth, seed, lamP, kCut, cascades: [] };
  // the spectrum's scale: the variance (Hs/4)² over the waves both grids hold, found by summing it once unscaled
  const parts = [new Cascade(LB, FFT_N, 0, kCut, sea, seed * 2 + 1, false)];
  yield;
  parts.push(new Cascade(LA, FFT_N, kCut, Infinity, sea, seed * 2 + 2, false));
  yield;
  const raw = parts.reduce((s, c) => s + c.var0, 0), k2 = raw > 0 ? (Hs / 4) ** 2 / raw : 0;
  for (const c of parts) c.scale(k2);
  sea.cascades = parts;
  sea.sig2 = parts.reduce((s, c) => s + c.slopeVar, 0);
  sea.foamK = cover > 1e-5 ? yield* foamBiasGen(sea, cover) : null;
  return sea;
}

/**
 * One grid of the spectrum: side L m, N × N wave numbers k = (2π/L)(i, j) (i, j from −N/2 to N/2 − 1), holding those
 * with kLo ≤ |k| < kHi. Its waves' heights are drawn once (Gaussian, by a hash of the seed and the wave number), then
 * scaled together to the spectrum's variance; surface(t) gives its surface at a moment. exact: its slopes by transforms
 * of their own (the short grid: its shortest waves are two texels long), else by differences (the long grid).
 */
export class Cascade {
  constructor(L, N, kLo, kHi, sea, seed, exact) {
    this.L = L; this.N = N; this.texel = L / N; this.seed = seed; this.exact = exact;
    const NN = N * N, dk = TAU / L, { g, depth, dir } = sea, wp = TAU / sea.Tp;
    this.kx = new Float64Array(NN); this.ky = new Float64Array(NN); this.k = new Float64Array(NN); this.om = new Float64Array(NN);
    this.ar = new Float64Array(NN); this.ai = new Float64Array(NN);
    let v = 0, sv = 0;
    for (let j = 0; j < N; j++) {
      const jj = j < N / 2 ? j : j - N;
      for (let i = 0; i < N; i++) {
        const ii = i < N / 2 ? i : i - N, o = j * N + i;
        const kx = ii * dk, ky = jj * dk, k = Math.hypot(kx, ky);
        this.kx[o] = kx; this.ky[o] = ky; this.k[o] = k;
        if (k === 0 || i === N / 2 || j === N / 2 || k < kLo || k >= kHi) continue;
        const w = omegaOf(k, depth, g);
        this.om[o] = loopOmega(w);
        // E(k) dk² = S(ω) D(θ) dω dθ: S(ω) (dω/dk) D(θ) / k, times the bin's area
        let dth = Math.atan2(ky, kx) - dir;
        dth -= TAU * Math.round(dth / TAU);
        const s = spreadS(w, wp), D = spreadNorm(s) * Math.abs(Math.cos(dth / 2)) ** (2 * s);
        const E = ((jonswapShape(w, wp) * groupSpeed(k, depth, g) * D) / k) * dk * dk;
        if (!(E > 0)) continue;
        // a Gaussian draw (Box and Muller from two hashes): E|a|² = E/2, so the field's variance is the spectrum's
        const u1 = Math.max(1e-12, hash(seed, o, 911)), u2 = hash(seed, o, 913), r = (Math.sqrt(-2 * Math.log(u1)) * Math.sqrt(E / 2)) / Math.SQRT2;
        this.ar[o] = r * Math.cos(TAU * u2); this.ai[o] = r * Math.sin(TAU * u2);
        // (the slopes the grid shows: by its differences when they're worked out so, a little less than the waves'
        // own for the shortest; what it misses is counted as roughness with what it doesn't hold)
        const tx = exact ? 1 : fd4(kx * this.texel), ty = exact ? 1 : fd4(ky * this.texel);
        v += E; sv += E * (kx * kx * tx * tx + ky * ky * ty * ty);
      }
    }
    // (the drawn heights' own variance, 2 Σ|a|², against the spectrum's: rescaled so this grid holds exactly its share)
    let drawn = 0;
    for (let o = 0; o < NN; o++) drawn += 2 * (this.ar[o] * this.ar[o] + this.ai[o] * this.ai[o]);
    const fix = drawn > 0 ? Math.sqrt(v / drawn) : 0;
    for (let o = 0; o < NN; o++) { this.ar[o] *= fix; this.ai[o] *= fix; }
    this.var0 = v; this.slope0 = sv;
    // each wave number and its opposite (whose fields are each other's conjugates) worked out once: the pairs, and the
    // rows the spectrum has anything in
    const pa = [], rows = new Uint8Array(N);
    for (let o = 0; o < NN; o++) {
      if (!(this.om[o] > 0)) continue;
      const i = o % N, j = (o / N) | 0, m = ((N - j) % N) * N + ((N - i) % N);
      rows[j] = 1;
      if (o < m) pa.push(o);
    }
    this.pairs = Int32Array.from(pa); this.rows = rows;
    this.mt = NaN; this.snap = new Map(); this.memo = null;
  }
  /** Scale every height by √k2 (the spectrum's level, once both grids are drawn). */
  scale(k2) {
    const f = Math.sqrt(k2);
    for (let o = 0; o < this.ar.length; o++) { this.ar[o] *= f; this.ai[o] *= f; }
    this.variance = this.var0 * k2; this.slopeVar = this.slope0 * k2;
    this.top = null;
  }
  /**
   * The spectrum turned to moment t and transformed: H(k) = a(k) e^{−iωt} + conj(a(−k)) e^{iωt} (so each wave number's
   * wave runs along k; H(−k) its conjugate), then the fields two real ones a transform: [h + i Dx], [Dy + i ∂h/∂x],
   * [∂h/∂y] for the exact grid, [h + i Dx], [Dy] for the other (D the sway, i k̂ H; ∂h/∂x i kx H). only 'D': [Dx + i Dy]
   * alone. Into this.B (six Float64Arrays: three pairs).
   */
  transform(t, only) {
    const N = this.N, NN = N * N, fft = fftN(N), B = (this.B ??= Array.from({ length: 6 }, () => new Float64Array(NN)));
    const n = only === 'D' ? 1 : this.exact ? 3 : 2;
    for (let q = 0; q < 2 * n; q++) B[q].fill(0);
    const [p1r, p1i, p2r, p2i, p3r, p3i] = B, { kx, ky, k, om, ar, ai, pairs } = this, dOnly = only === 'D', exact = this.exact;
    for (let q = 0; q < pairs.length; q++) {
      const o = pairs[q], i = o % N, j = (o / N) | 0, m = ((N - j) % N) * N + ((N - i) % N);
      const ph = (om[o] * t) % TAU, c = Math.cos(ph), s = Math.sin(ph);
      const Hr = ar[o] * c + ai[o] * s + ar[m] * c + ai[m] * s, Hi = ai[o] * c - ar[o] * s - ai[m] * c + ar[m] * s;
      const K = k[o], X = kx[o], Y = ky[o], ux = X / K, uy = Y / K;
      // two real fields A + i B in one transform: at k (Â_re − B̂_im, Â_im + B̂_re), at −k (where each field's spectrum is
      // its conjugate) (Â_re + B̂_im, B̂_re − Â_im); a field's spectrum times i is (−im, re)
      // Dx = i ux H, Dy = i uy H, ∂h/∂x = i kx H, ∂h/∂y = i ky H
      const dxr = -ux * Hi, dxi = ux * Hr, dyr = -uy * Hi, dyi = uy * Hr;
      if (dOnly) { put(p1r, p1i, o, m, dxr, dxi, dyr, dyi); continue; }
      put(p1r, p1i, o, m, Hr, Hi, dxr, dxi);
      if (exact) { put(p2r, p2i, o, m, dyr, dyi, -X * Hi, X * Hr); put(p3r, p3i, o, m, -Y * Hi, Y * Hr, 0, 0); }
      else put(p2r, p2i, o, m, dyr, dyi, 0, 0);
    }
    const rows = this.rows;
    fft.fft2(p1r, p1i, rows);
    if (n > 1) fft.fft2(p2r, p2i, rows);
    if (n > 2) fft.fft2(p3r, p3i, rows);
    return B;
  }
  /**
   * The biggest waves of the grid, for the flight: their wave numbers, speeds and heights, most energetic first (each
   * entry the whole of k's part of the field: the field is twice the real part of Σ a e^{i(k·x − ωt)}).
   */
  topWaves(K) {
    if (this.top && this.top.K === K) return this.top;
    const N = this.N, idx = [];
    for (let o = 0; o < N * N; o++) if (this.om[o] > 0) idx.push(o);
    idx.sort((p, q) => this.ar[q] ** 2 + this.ai[q] ** 2 - (this.ar[p] ** 2 + this.ai[p] ** 2) || p - q);
    const n = Math.min(K, idx.length), T = { K, n, kx: new Float64Array(n), ky: new Float64Array(n), ux: new Float64Array(n), uy: new Float64Array(n), om: new Float64Array(n), ar: new Float64Array(n), ai: new Float64Array(n), held: 0 };
    let held = 0;
    for (let q = 0; q < n; q++) {
      const o = idx[q];
      T.kx[q] = this.kx[o]; T.ky[q] = this.ky[o]; T.ux[q] = this.kx[o] / this.k[o]; T.uy[q] = this.ky[o] / this.k[o]; T.om[q] = this.om[o];
      T.ar[q] = this.ar[o]; T.ai[q] = this.ai[o];
      held += 2 * (this.ar[o] ** 2 + this.ai[o] ** 2);
    }
    T.held = held / Math.max(1e-30, this.variance);
    this.top = T;
    return T;
  }
  /**
   * The surface at moment t as the picture reads it, kept for t: per texel (texel (i, j) at (i, j)·texel m of the plane,
   * the grid repeating every L), the sway undone (the surface over the texel's own point: x₀ = p − λ D(x₀) to second
   * order, p − λD + λ²(∇D)D, and the fields carried there by their own slopes and curvatures), its height, its slopes
   * (∇h carried through the sway's Jacobian: steeper on the sharpened crests) and its Jacobian J; then the mip levels
   * (n = N, N/2 ... 1), each with the slopes' variance its averaging hid, and the foam (foamK: makeOcean's, or none).
   * { mips: [{ n, texel, h (heights), d (five a texel: h, ∂h/∂x, ∂h/∂y, the slopes' hidden variance, foam) }] }.
   */
  surface(t, foamK) {
    if (this.mt === t && this.S) return this.S;
    const N = this.N, NN = N * N, B = this.transform(t), tx = this.texel, lam = CHOP, exact = this.exact;
    const h = B[0], Dx = B[1], Dy = B[2];
    const S = (this.S ??= { mips: [] });
    if (!S.mips.length) for (let n = N; n >= 1; n >>= 1) S.mips.push({ n, texel: this.L / n, h: new Float32Array(n * n), d: new Float32Array(n * n * 5) });
    // the slopes: the exact grid's from its transforms, the other's by fourth-order differences
    let SX, SY;
    if (exact) { SX = B[3]; SY = B[4]; } else { SX = (this.SX ??= new Float64Array(NN)); SY = (this.SY ??= new Float64Array(NN)); diff4(h, N, tx, SX, SY); }
    const JX = (this.JX ??= new Float64Array(NN)), JY = (this.JY ??= new Float64Array(NN)), JXY = (this.JXY ??= new Float64Array(NN)), tmp = (this.T1 ??= new Float64Array(NN));
    diff4(Dx, N, tx, JX, JXY); diff4(Dy, N, tx, tmp, JY);
    const HXX = (this.HXX ??= new Float64Array(NN)), HXY = (this.HXY ??= new Float64Array(NN)), HYY = (this.HYY ??= new Float64Array(NN));
    diff2(SX, N, tx, HXX, HXY); diff2(SY, N, tx, tmp, HYY);
    const M0 = S.mips[0], J = (this.J ??= new Float32Array(NN)), D0 = M0.d, H0 = M0.h, FO = (this.FO ??= new Float32Array(NN));
    for (let o = 0; o < NN; o++) {
      const dx = Dx[o], dy = Dy[o], jxx = JX[o], jyy = JY[o], jxy = JXY[o];
      // the point under texel o: δ = −λD + λ²(∇D)D
      const ex = -lam * dx + lam * lam * (jxx * dx + jxy * dy), ey = -lam * dy + lam * lam * (jxy * dx + jyy * dy);
      const sx = SX[o], sy = SY[o], hxx = HXX[o], hxy = HXY[o], hyy = HYY[o];
      const H = h[o] + sx * ex + sy * ey + 0.5 * (hxx * ex * ex + 2 * hxy * ex * ey + hyy * ey * ey);
      const gx = sx + hxx * ex + hxy * ey, gy = sy + hxy * ex + hyy * ey;
      const A = 1 + lam * jxx, D = 1 + lam * jyy, Bq = lam * jxy, det = A * D - Bq * Bq, dc = det > 0.2 ? det : 0.2;
      const q = o * 5;
      H0[o] = H; D0[q] = H; D0[q + 1] = (D * gx - Bq * gy) / dc; D0[q + 2] = (-Bq * gx + A * gy) / dc; D0[q + 3] = 0; J[o] = det;
    }
    this.foamOf(t, foamK, FO);
    for (let o = 0; o < NN; o++) D0[o * 5 + 4] = FO[o];
    // the mips: each texel the average of the four under it, and the slopes' spread that average hides
    for (let m = 1; m < S.mips.length; m++) {
      const P = S.mips[m - 1].d, C = S.mips[m].d, CH = S.mips[m].h, n = S.mips[m].n, pn = S.mips[m - 1].n;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = (2 * j * pn + 2 * i) * 5, b = a + 5, c = a + pn * 5, d = c + 5, o = j * n + i, q = o * 5;
        const ax = P[a + 1], bx = P[b + 1], cx = P[c + 1], dxx = P[d + 1], ay = P[a + 2], by = P[b + 2], cy = P[c + 2], dyy = P[d + 2];
        const mx = (ax + bx + cx + dxx) * 0.25, my = (ay + by + cy + dyy) * 0.25;
        const m2 = (ax * ax + bx * bx + cx * cx + dxx * dxx + ay * ay + by * by + cy * cy + dyy * dyy) * 0.25 - mx * mx - my * my;
        const hh = (P[a] + P[b] + P[c] + P[d]) * 0.25;
        C[q] = hh; CH[o] = hh; C[q + 1] = mx; C[q + 2] = my;
        C[q + 3] = (P[a + 3] + P[b + 3] + P[c + 3] + P[d + 3]) * 0.25 + (m2 > 0 ? m2 : 0);
        C[q + 4] = (P[a + 4] + P[b + 4] + P[c + 4] + P[d + 4]) * 0.25;
      }
    }
    this.mt = t;
    return S;
  }
  /**
   * The foam on the grid at moment t, into F (0..1 a texel): where the surface folds now (J under the sea's bias), and
   * where it folded at the moments before on the mission's clock (every FOAM_DT s, the last FOAM_K of them), each faded
   * by its age (e^(−age / τ), τ 3 s: a whitecap's foam, Callaghan et al.). Those moments' folds are worked out once each
   * and kept, the same whenever they're asked for: a renderer that starts now draws the foam one that flew here does.
   */
  foamOf(t, foamK, F) {
    const NN = this.N * this.N, J = this.J;
    if (!foamK) { F.fill(0); return F; }
    const { bias, soft } = foamK, slot = Math.floor(t / FOAM_DT);
    // the moments' folds, each faded to the latest moment's age (kept while it's the latest): max_k S_k e^{−(t − t_k)/τ}
    // is e^{−(t − t_slot)/τ} times that
    if (!this.memo || this.memo.slot !== slot || this.memo.bias !== bias) {
      const Mm = this.memo && this.memo.M ? this.memo.M : new Float32Array(NN);
      Mm.fill(0);
      for (let k = 0; k < FOAM_K; k++) {
        const s = slot - k, f = Math.exp((-k * FOAM_DT) / FOAM_TAU) / 255, Sn = this.snapAt(s, foamK);
        for (let o = 0; o < NN; o++) { const v = Sn[o] * f; if (v > Mm[o]) Mm[o] = v; }
      }
      this.memo = { slot, bias, M: Mm };
      for (const key of this.snap.keys()) if (key <= slot - FOAM_K) this.snap.delete(key);
    }
    const fade = Math.exp(-(t - slot * FOAM_DT) / FOAM_TAU), Mm = this.memo.M;
    for (let o = 0; o < NN; o++) { const v = (bias - J[o]) / soft, a = Mm[o] * fade; F[o] = v >= 1 ? 1 : v > a ? v : a; }
    return F;
  }
  /** Where the grid folded at the moment slot·FOAM_DT (0..255 a texel), worked out once and kept. */
  snapAt(slot, foamK) {
    let S = this.snap.get(slot);
    if (S) return S;
    const N = this.N, NN = N * N, J = this.jacobianAt(slot * FOAM_DT), { bias, soft } = foamK;
    S = new Uint8Array(NN);
    for (let o = 0; o < NN; o++) { const v = (bias - J[o]) / soft; S[o] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255); }
    this.snap.set(slot, S);
    return S;
  }
  /** The sway's Jacobian over the grid at moment t (1 flat, under 0 folded): its own transform, not the frame's. */
  jacobianAt(t) {
    const N = this.N, NN = N * N, B = this.transform(t, 'D'), out = new Float32Array(NN), lam = CHOP;
    const JX = new Float64Array(NN), JY = new Float64Array(NN), JXY = new Float64Array(NN), tmp = new Float64Array(NN);
    diff4(B[0], N, this.texel, JX, JXY); diff4(B[1], N, this.texel, tmp, JY);
    for (let o = 0; o < NN; o++) { const a = 1 + lam * JX[o], d = 1 + lam * JY[o], b = lam * JXY[o]; out[o] = a * d - b * b; }
    // (the frame's own fields were overwritten: the next surface() works its moment out again)
    this.mt = NaN;
    return out;
  }
}
/** How much of a wave's slope fourth-order differences keep, at θ = k × the texel: (8 sin θ − sin 2θ) / 6θ. */
const fd4 = (t) => (Math.abs(t) < 1e-9 ? 1 : (8 * Math.sin(t) - Math.sin(2 * t)) / (6 * t));
/** Two real fields' spectra at k (ar, ai) and (br, bi) packed as A + i B at k (index o) and −k (index m). */
function put(Pr, Pi, o, m, ar, ai, br, bi) { Pr[o] = ar - bi; Pi[o] = ai + br; Pr[m] = ar + bi; Pi[m] = br - ai; }
/** A periodic grid's derivatives along x and y by fourth-order central differences (texel s m): into DX, DY. */
function diff4(F, N, s, DX, DY) {
  const m = N - 1, k = 1 / (12 * s);
  for (let j = 0; j < N; j++) {
    const r = j * N, u1 = ((j + 1) & m) * N, u2 = ((j + 2) & m) * N, d1 = ((j - 1) & m) * N, d2 = ((j - 2) & m) * N;
    for (let i = 0; i < N; i++) {
      const i1 = (i + 1) & m, i2 = (i + 2) & m, im1 = (i - 1) & m, im2 = (i - 2) & m;
      DX[r + i] = (8 * (F[r + i1] - F[r + im1]) - (F[r + i2] - F[r + im2])) * k;
      DY[r + i] = (8 * (F[u1 + i] - F[d1 + i]) - (F[u2 + i] - F[d2 + i])) * k;
    }
  }
}
/** The same by second-order differences (for the curvatures that carry the fields to the swayed point). */
function diff2(F, N, s, DX, DY) {
  const m = N - 1, k = 1 / (2 * s);
  for (let j = 0; j < N; j++) {
    const r = j * N, u1 = ((j + 1) & m) * N, d1 = ((j - 1) & m) * N;
    for (let i = 0; i < N; i++) { DX[r + i] = (F[r + ((i + 1) & m)] - F[r + ((i - 1) & m)]) * k; DY[r + i] = (F[u1 + i] - F[d1 + i]) * k; }
  }
}

/**
 * The bias the foam's fold test takes for a sea (makeOcean's) so that the sea is as white as Monahan's cover for its
 * wind says (whitecapCover): the whitecaps breaking now and the foam they left fading over the seconds before (Monahan's
 * cover counts both), white at half strength or more over that share of the sea. A texel is that white where it folds
 * now (J under bias − soft/2) or folded k moments ago under bias − soft/(2 e^(−k FOAM_DT / τ)) (its foam faded since);
 * so each texel has a bias from which it's white, and the sea's is the quantile of those (over both grids at two
 * moments) that leaves the two grids together as white as the cover. The ramp narrow (soft): a fold is foam or it isn't, no veil of faint white over the whole sea.
 */
export function foamBias(sea, cover) {
  const job = foamBiasGen(sea, cover);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/**
 * The k-th smallest number of `a` (0-based), the very one `a.slice().sort()[k]` gives (a typed array's numerical order: -0 before +0, NaNs last), in linear
 * time (Hoare's selection); `a` is reordered (its NaNs dropped from the front part).
 */
export function kthSmallest(a, k) {
  const n = a.length;
  let m = 0, nNeg = 0, nNegZero = 0;
  for (let i = 0; i < n; i++) { const v = a[i]; if (v !== v) continue; if (v < 0) nNeg++; else if (v === 0 && 1 / v < 0) nNegZero++; a[m++] = v; } // (the NaNs left out: they sort last)
  if (k >= m) return NaN;
  let lo = 0, hi = m - 1;
  while (hi > lo) {
    const mid = (lo + hi) >> 1, x = a[lo], y = a[mid], z = a[hi], piv = x < y ? (y < z ? y : x < z ? z : x) : (x < z ? x : y < z ? z : y); // (the middle of three)
    let i = lo, j = hi;
    while (i <= j) { while (a[i] < piv) i++; while (a[j] > piv) j--; if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; } }
    if (k <= j) hi = j; else if (k >= i) lo = i; else break;
  }
  const v = a[k];
  return v === 0 ? (k < nNeg + nNegZero ? -0 : 0) : v; // (a zero: -0 where the sort put one there)
}
/** foamBias as a job: it hands the frame back after each of its transforms (makeOceanGen). */
export function* foamBiasGen(sea, cover) {
  const soft = 0.05, K = Math.floor((FOAM_TAU * Math.LN2) / FOAM_DT), parts = [];
  for (const c of sea.cascades) for (const t0 of [7.5, 20]) {
    let B = null;
    for (let k = 0; k <= K; k++) {
      const J = c.jacobianAt(t0 - k * FOAM_DT), add = (0.5 * soft) / Math.exp((-k * FOAM_DT) / FOAM_TAU);
      if (!B) B = Float64Array.from(J, (v) => v + add);
      else for (let o = 0; o < J.length; o++) { const v = J[o] + add; if (v < B[o]) B[o] = v; }
      yield;
    }
    parts.push(B);
  }
  // (one typed array; of its numerical order only the one quantile is wanted: picked in linear time (kthSmallest), the very number the sort put there, in a
  // frame of its own. The sort was ~25 ms of one frame near a world with seas on a loaded machine: docs/engine/cpu-frame2.md)
  const need = new Float64Array(parts.reduce((n, B) => n + B.length, 0));
  for (let q = 0, at = 0; q < parts.length; q++) { need.set(parts[q], at); at += parts[q].length; }
  yield;
  // (the picture adds the two grids' foam at a point, each laid out apart: each white over p of the sea, the two together
  // over 1 − (1 − p)², the cover)
  const p = 1 - Math.sqrt(Math.max(0, 1 - cover)), bias = kthSmallest(need, Math.min(need.length - 1, Math.max(0, Math.floor(p * need.length))));
  return { bias: Math.max(-1, Math.min(1.4, bias)), soft };
}

// Sine and cosine from a table, linear between its points (to 3e-7): the flight sums thousands of waves a sample, and the machine's own are several times dearer.
const SIN_N = 4096, SIN = Float64Array.from({ length: SIN_N + SIN_N / 4 + 2 }, (_, i) => Math.sin((i * TAU) / SIN_N)), TO_TABLE = SIN_N / TAU;

/**
 * A grid's waves at a moment: each wave's height and sway as one phasor, a e^(-iωt) (T.pr, T.pi), worked out once for the moment and shared by every point asked at it (a hull's five points, the
 * floating points, the racers): only the place's part, k·p, is left to each. The last few moments are kept (a step asks for two or three: the racers' sub-steps).
 */
export function phasorsOf(T, t) {
  if (T.pt === t) return T;
  const kept = (T.kept ??= []);
  let e = kept.find((k) => k.t === t);
  if (!e) {
    e = kept.length < 4 ? { t, pr: new Float64Array(T.n), pi: new Float64Array(T.n) } : kept.shift();
    e.t = t;
    for (let q = 0; q < T.n; q++) {
      const th = (T.om[q] * t) % TAU, c = Math.cos(th), s = Math.sin(th);
      e.pr[q] = T.ar[q] * c + T.ai[q] * s; e.pi[q] = T.ai[q] * c - T.ar[q] * s;
    }
    kept.push(e);
  }
  T.pt = t; T.pr = e.pr; T.pi = e.pi;
  return T;
}

/**
 * A grid's waves' height alone at a point and moment (m), the sway undone by one step (x₀ = p − λ D(p), then the height at x₀): what the racers ride, many times a step. T: a grid's top waves
 * (or a slice of them: watersurface.js).
 */
export function sampleHeight(T, x, y, t, nSway = T.n) {
  phasorsOf(T, t);
  const { kx: KX, ky: KY, ux: UX, uy: UY, pr, pi, n } = T;
  let dx = 0, dy = 0;
  for (let q = 0, m = Math.min(n, nSway); q < m; q++) { // (the sway from the biggest waves alone: they carry nearly all of it)
    let u = (KX[q] * x + KY[q] * y) * TO_TABLE;
    u -= SIN_N * Math.floor(u / SIN_N);
    const i = u | 0, f = u - i, s = SIN[i] + (SIN[i + 1] - SIN[i]) * f, c = SIN[i + SIN_N / 4] + (SIN[i + SIN_N / 4 + 1] - SIN[i + SIN_N / 4]) * f, im = pr[q] * s + pi[q] * c;
    dx -= UX[q] * im; dy -= UY[q] * im;
  }
  const px = x - CHOP * 2 * dx, py = y - CHOP * 2 * dy;
  let h = 0;
  for (let q = 0; q < n; q++) {
    let u = (KX[q] * px + KY[q] * py) * TO_TABLE;
    u -= SIN_N * Math.floor(u / SIN_N);
    const i = u | 0, f = u - i, s = SIN[i] + (SIN[i + 1] - SIN[i]) * f, c = SIN[i + SIN_N / 4] + (SIN[i + SIN_N / 4 + 1] - SIN[i + SIN_N / 4]) * f;
    h += pr[q] * c - pi[q] * s;
  }
  return 2 * h;
}

/**
 * The flight's sample of one grid at a point (x, y m on its anchor's plane) and moment t: the sea's surface over that
 * point as the picture draws it (the sway undone: the point under it found by two steps of x₀ = p − λ D(x₀)), from its
 * biggest waves summed directly. Into out: [h, sx, sy, J] (m, the slopes east and north, the Jacobian).
 */
export function sampleWaves(T, x, y, t, out) {
  phasorsOf(T, t);
  const { kx: KX, ky: KY, ux: UX, uy: UY, pr, pi, n } = T;
  let px = x, py = y;
  for (let it = 0; it < 3; it++) {
    let h = 0, dx = 0, dy = 0, sx = 0, sy = 0, jxx = 0, jyy = 0, jxy = 0;
    const last = it === 2;
    for (let q = 0; q < n; q++) {
      const kx = KX[q], ky = KY[q];
      let u = (kx * px + ky * py) * TO_TABLE;
      u -= SIN_N * Math.floor(u / SIN_N);
      const i = u | 0, f = u - i, s = SIN[i] + (SIN[i + 1] - SIN[i]) * f, c = SIN[i + SIN_N / 4] + (SIN[i + SIN_N / 4 + 1] - SIN[i + SIN_N / 4]) * f;
      // a e^{iφ}: its real part the height's, its imaginary part the sway's (D = −2 k̂ Im(a e^{iφ}))
      const im = pr[q] * s + pi[q] * c;
      dx -= UX[q] * im; dy -= UY[q] * im;
      if (last) { const re = pr[q] * c - pi[q] * s; h += re; sx -= kx * im; sy -= ky * im; jxx -= kx * UX[q] * re; jyy -= ky * UY[q] * re; jxy -= kx * UY[q] * re; }
    }
    if (!last) { px = x - CHOP * 2 * dx; py = y - CHOP * 2 * dy; continue; }
    // (the sums count each pair once: the field is twice the real part)
    const a = 1 + CHOP * 2 * jxx, d = 1 + CHOP * 2 * jyy, b = CHOP * 2 * jxy, J = a * d - b * b, Jc = J > 0.2 ? J : 0.2;
    out[0] = 2 * h; out[1] = (d * 2 * sx - b * 2 * sy) / Jc; out[2] = (-b * 2 * sx + a * 2 * sy) / Jc; out[3] = J;
  }
  return out;
}
