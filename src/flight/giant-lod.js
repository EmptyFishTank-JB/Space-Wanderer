// A giant's detail kept still on the world as the distance changes (card only; the owner's ripples, 2026-12-30, docs/ripples/README.md): the amplitude noise at a continuous level
// of detail (lodNoise) and the streaks filtered over each pixel (streakOct). Each is GLSL for gpu-giant-glsl.js and its twin in float64 here, for tests/giant-lod.test.mjs.
//
// lodNoise. The fine amplitude noise under the ridged streaks (giantflow.js cornerAt's A1) was sampled at max(250 kh, 30 px) km: its size tied to each pixel's km, so its lattice
// stretched with the distance, its lines ran round the point under the eye (where a pixel's km is least) in rings, and the rings slid in and out as the ship closed in or drew
// away in gravity cruise: the ripples. Now its octaves are fixed on the world, L0 * 2^k, and the two either side of the size the pixel wants are crossfaded by where it falls
// between them (the contrast kept: divided by the root of the weights' squares). Where the pixel wants L0 or less it is the one octave at L0 with no offset: the noise as it was.
//
// streakOct. The streaks (gpu-giant-glsl.js streaks, giantflow.js
// streaksIn) are a 1D value noise across the streamlines, its finer octaves ridged (0.15 - |n|: thin bright hairs with a sharp crease between). Sampled once at each pixel's middle,
// those dense, nearly parallel lines beat against the pixel grid: seen in perspective the beat's fringes are rings round the point under the eye (a zone plate's), and they slide
// and shimmer as the distance changes in gravity cruise. The ridges' creases have detail at every size, so no choice of the octaves' window alone removes it.
//
// Here each octave's noise (and its slope, for the ridges' light) is the mean over the pixel's footprint along the streamline label chi: a tent STREAK_TAPS taps wide, its half-width
// STREAK_FOOT times the pixel's width in chi (|dchi/dx| + |dchi/dy|: a pixel square's span across the label's lines). Where the footprint is under STREAK_TAP0 of an octave's cell the
// one sample in the middle is its mean already (the difference under a hundredth of the octave's range: tests/giant-lod.test.mjs), so the coarse octaves cost one tap.
// Nothing above the pixel's Nyquist limit is left to fold back, and what is under it (the streaks a pixel can show) stays as sharp as before.
//
// The processor's picture keeps its own unfiltered streaks (the card leads; the processor draws what it drew).

/**
 * GLSL ES 3.00: lodNoise(P, o, L0, Lw, s): the noise vn3 (gpu-giant-glsl.js's) at a continuous level of detail, -0.5..0.5 about 0, P in km (the call's axes, scaled as it scales
 * them), o its lattice offset, L0 the finest octave's size, Lw the size the pixel wants. Needs vn3(vec3, int).
 */
export const LOD_NOISE_GLSL = `
float lodNoise(vec3 P, vec3 o, float L0, float Lw, int s) {
  float kc = max(0.0, log2(Lw / L0)), kf = floor(kc), fr = kc - kf, la = L0 * exp2(kf);
  float n0 = vn3(P / la + o + vec3(kf * 37.0, 0.0, 0.0), s) - 0.5;
  if (fr <= 0.0) return n0;
  float n1 = vn3(P / (la * 2.0) + o + vec3((kf + 1.0) * 37.0, 0.0, 0.0), s) - 0.5, w0 = 1.0 - fr;
  return (w0 * n0 + fr * n1) / sqrt(w0 * w0 + fr * fr);
}
`;

/** The taps of the tent (the loop's bound in the shader). */
export const STREAK_TAPS = 8;
/** The tent's half-width, in the pixel's footprint along chi. */
export const STREAK_FOOT = 1.0;
/** Under this footprint (in an octave's cells) one tap. */
export const STREAK_TAP0 = 1 / 64;

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

/**
 * GLSL ES 3.00: streakOct(x, wl, si, rg): one octave at x (its cells), the footprint's half-width wl (its cells), its table offset si, ridged or not; returns (the noise as
 * giantflow.js streaksIn's n, its slope dn along x), each the tent's mean. Needs nt(int) (gpu-giant-glsl.js's table hash).
 */
export const STREAK_GLSL = `
const int STREAK_TAPS = ${STREAK_TAPS};
const float STREAK_FOOT = ${f(STREAK_FOOT)};
const float STREAK_TAP0 = ${f(STREAK_TAP0)};
vec2 streakTap(float x, int si, bool rg) {
  float xf = floor(x), fu = x - xf;
  int i = (int(xf) + si) & 4095;
  float ha = nt(i), hb = nt(i + 1), n0 = ha + (hb - ha) * fu * fu * (3.0 - 2.0 * fu) - 0.5, d0 = (hb - ha) * 6.0 * fu * (1.0 - fu);
  return rg ? vec2(0.15 - abs(n0), n0 < 0.0 ? d0 : -d0) : vec2(n0, d0);
}
vec2 streakOct(float x, float wl, int si, bool rg) {
  if (wl < STREAK_TAP0) return streakTap(x, si, rg);
  vec2 s = vec2(0.0);
  float ws = 0.0;
  for (int t = 0; t < ${STREAK_TAPS}; t++) { // (the bound a literal: tests/gpu-giant.test.mjs)
    float o = ((float(t) + 0.5) / float(STREAK_TAPS)) * 2.0 - 1.0, w = 1.0 - abs(o);
    s += w * streakTap(x + o * wl, si, rg);
    ws += w;
  }
  return s / ws;
}
`;

// ───────── the shaders' twins, in float64 (for the tests) ─────────
/** gpu-giant-glsl.js h3: the four integers' hash. */
export function h3Js(x, y, z, s) {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** gpu-giant-glsl.js vn3: the 3D value noise. */
export function vn3Js(px, py, pz, s) {
  const fx = Math.floor(px), fy = Math.floor(py), fz = Math.floor(pz), sm = (t) => t * t * (3 - 2 * t), tx = sm(px - fx), ty = sm(py - fy), tz = sm(pz - fz);
  const c = (i, j, k) => h3Js(fx + i, fy + j, fz + k, s), L = (a, b, t) => a + (b - a) * t;
  return L(L(L(c(0, 0, 0), c(1, 0, 0), tx), L(c(0, 1, 0), c(1, 1, 0), tx), ty), L(L(c(0, 0, 1), c(1, 0, 1), tx), L(c(0, 1, 1), c(1, 1, 1), tx), ty), tz);
}
/** lodNoise's twin: P, o as [x, y, z]. */
export function lodNoiseJs(P, o, L0, Lw, s) {
  const kc = Math.max(0, Math.log2(Lw / L0)), kf = Math.floor(kc), fr = kc - kf, la = L0 * 2 ** kf;
  const at = (L, k) => vn3Js(P[0] / L + o[0] + k * 37, P[1] / L + o[1], P[2] / L + o[2], s) - 0.5;
  const n0 = at(la, kf);
  if (fr <= 0) return n0;
  const n1 = at(la * 2, kf + 1), w0 = 1 - fr;
  return (w0 * n0 + fr * n1) / Math.sqrt(w0 * w0 + fr * fr);
}
/** gpu-giant-glsl.js nt: the 1D noise's table as its hash, key from gpu-giant.js NT_KEY. */
export function ntJs(i, key) {
  let h = (Math.imul(i & 4095, 374761393) ^ key) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** streakTap's twin: [n, dn]. */
export function streakTapJs(x, si, rg, key) {
  const xf = Math.floor(x), fu = x - xf, i = (xf + si) & 4095;
  const ha = ntJs(i, key), hb = ntJs(i + 1, key), n0 = ha + (hb - ha) * fu * fu * (3 - 2 * fu) - 0.5, d0 = (hb - ha) * 6 * fu * (1 - fu);
  return rg ? [0.15 - Math.abs(n0), n0 < 0 ? d0 : -d0] : [n0, d0];
}
/** streakOct's twin: [n, dn], the tent's mean over x +- wl. */
export function streakOctJs(x, wl, si, rg, key) {
  if (wl < STREAK_TAP0) return streakTapJs(x, si, rg, key);
  let n = 0, d = 0, ws = 0;
  for (let t = 0; t < STREAK_TAPS; t++) {
    const o = ((t + 0.5) / STREAK_TAPS) * 2 - 1, w = 1 - Math.abs(o), s = streakTapJs(x + o * wl, si, rg, key);
    n += w * s[0]; d += w * s[1]; ws += w;
  }
  return [n / ws, d / ws];
}
