// The wind sea's Fourier transform on the graphics card (the WIND FFT of gpu-sea-draw.js; its shaders gpu-sea-fft-glsl.js), as far as it is pure: what the card is handed for each grid of the spectrum,
// and a JS twin of its passes, in the shader's own steps, so Node can hold the card to the processor's transform (sea-fft.js Cascade).
//
// The card turns each wave of a grid to the mission's moment from the drawn heights a(k) (a texture, sent once a grid) and the loop's phase: every frequency is a whole number of turns in SEA_LOOP seconds
// (sea-fft.js), so the card only ever needs the clock's place in that loop, a number under one (float32 holds it; the mission time itself, about 1e9 s, it cannot). The fields go two to a complex
// transform and four transforms to two RGBA targets: (h + i Dx, Dy + i dh/dx) and (dh/dy + i dDx/dx, dDy/dy + i dDx/dy); the FFT is Stockham's radix 2 (no bit reversal), rows then columns.
import { SEA_LOOP, CHOP, FFT_N } from './sea-fft.js';

const TAU = Math.PI * 2;
/** The grids the card's atlas holds side by side: four across, two down (each a patch's one cascade: layer 2 k + c). */
export const ATLAS = { cols: 4, rows: 2, tiles: 8, n: FFT_N };
/** Where a mission time stands in the loop, 0..1 (float64 here; the card's uniform). */
export const loopPhase = (mt) => { const f = (mt % SEA_LOOP) / SEA_LOOP; return f < 0 ? f + 1 : f; };
/** A grid's drawn heights as the card's texture reads them: N x N RGBA (a re, a im, the frequency's number of turns a loop (0: no wave), 0). */
export function packSpectrum(c, out = new Float32Array(c.N * c.N * 4)) {
  const w0 = TAU / SEA_LOOP;
  for (let o = 0; o < c.N * c.N; o++) { out[o * 4] = c.ar[o]; out[o * 4 + 1] = c.ai[o]; out[o * 4 + 2] = c.om[o] > 0 ? Math.round(c.om[o] / w0) : 0; out[o * 4 + 3] = 0; }
  return out;
}
/** How much of a wave's slope fourth-order differences keep (sea-fft.js's own): the long grid's slopes are the processor's differences, so the card takes the same off them. */
const fd4 = (t) => (Math.abs(t) < 1e-9 ? 1 : (8 * Math.sin(t) - Math.sin(2 * t)) / (6 * t));

/**
 * The spectrum's shader at one texel (i, j) of a grid: the eight fields' spectra at its k, packed into the two targets' texels [r, g, b, a] (two complex numbers each). The shader's own arithmetic.
 * A: the grid's packSpectrum; L its side; exact its slopes by transform (the short grid).
 */
export function spectrumTexel(A, N, L, exact, i, j, phase, o0, o1) {
  o0.fill(0); o1.fill(0);
  const at = (x, y) => (y * N + x) * 4, a = at(i, j), m = at((N - i) % N, (N - j) % N), n = A[a + 2];
  if (!(n >= 0.5)) return;
  let t = n * phase; t -= Math.floor(t);
  const c = Math.cos(TAU * t), s = Math.sin(TAU * t);
  const Hr = A[a] * c + A[a + 1] * s + A[m] * c + A[m + 1] * s, Hi = A[a + 1] * c - A[a] * s - A[m + 1] * c + A[m] * s;
  const dk = TAU / L, texel = L / N, ii = i < N / 2 ? i : i - N, jj = j < N / 2 ? j : j - N, kx = ii * dk, ky = jj * dk, k = Math.hypot(kx, ky), ux = kx / k, uy = ky / k;
  const fx = fd4(kx * texel), fy = fd4(ky * texel), gx = exact ? kx : kx * fx, gy = exact ? ky : ky * fy;
  // (each field's spectrum: i times a real multiplier for the sway and the slopes, a plain real one for the sway's derivatives)
  const Dx = [-ux * Hi, ux * Hr], Dy = [-uy * Hi, uy * Hr], Sx = [-gx * Hi, gx * Hr], Sy = [-gy * Hi, gy * Hr];
  const xx = -kx * fx * ux, yy = -ky * fy * uy, xy = -ky * fy * ux;
  const Jxx = [xx * Hr, xx * Hi], Jyy = [yy * Hr, yy * Hi], Jxy = [xy * Hr, xy * Hi];
  const put = (out, q, A0, B0) => { out[q] = A0[0] - B0[1]; out[q + 1] = A0[1] + B0[0]; };
  put(o0, 0, [Hr, Hi], Dx); put(o0, 2, Dy, Sx);
  put(o1, 0, Sy, Jxx); put(o1, 2, Jyy, Jxy);
}
/** The Stockham pass's arithmetic at index idx of a line of N, sub-transform size Ns: { i0, i1, c, s } (the two inputs' indexes and the second's twiddle). The shader's own. */
export function stockham(idx, Ns, N) {
  const base = Math.floor(idx / (2 * Ns)) * Ns, off = idx % Ns, i0 = base + off, ang = (TAU * (idx % (2 * Ns))) / (2 * Ns);
  return { i0, i1: i0 + N / 2, c: Math.cos(ang), s: Math.sin(ang) };
}
/** A line pass over an N x N RGBA grid (two complex numbers a texel), along x (axis 0) or y (1), into out. */
export function fftStep(src, out, N, Ns, axis) {
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const p = stockham(axis ? y : x, Ns, N), q = (axis ? p.i0 * N + x : y * N + p.i0) * 4, r = (axis ? p.i1 * N + x : y * N + p.i1) * 4, o = (y * N + x) * 4;
    for (let c = 0; c < 4; c += 2) {
      const re = src[r + c], im = src[r + c + 1];
      out[o + c] = src[q + c] + p.c * re - p.s * im;
      out[o + c + 1] = src[q + c + 1] + p.s * re + p.c * im;
    }
  }
}
/**
 * One grid through the card's passes, in float64 (or float32 with fround: Math.fround each stage's texels, as the card's RGBA32F holds them): returns { h, dx, dy, sx, sy, jxx, jyy, jxy } (N x N each),
 * the same fields Cascade.transform and jacobianAt hold.
 */
export function gridTwin(c, mt, fround = false) {
  const N = c.N, A = packSpectrum(c), phase = loopPhase(mt), o0 = new Float64Array(4), o1 = new Float64Array(4);
  let t0 = new Float64Array(N * N * 4), t1 = new Float64Array(N * N * 4), u0 = new Float64Array(N * N * 4), u1 = new Float64Array(N * N * 4);
  const F = fround ? (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.fround(a[i]); } : () => {};
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { spectrumTexel(A, N, c.L, c.exact, i, j, phase, o0, o1); t0.set(o0, (j * N + i) * 4); t1.set(o1, (j * N + i) * 4); }
  F(t0); F(t1);
  for (const axis of [0, 1]) for (let Ns = 1; Ns < N; Ns *= 2) {
    fftStep(t0, u0, N, Ns, axis); fftStep(t1, u1, N, Ns, axis); F(u0); F(u1);
    [t0, u0] = [u0, t0]; [t1, u1] = [u1, t1];
  }
  const pick = (T, q) => Float64Array.from({ length: N * N }, (_, o) => T[o * 4 + q]);
  return { h: pick(t0, 0), dx: pick(t0, 1), dy: pick(t0, 2), sx: pick(t0, 3), sy: pick(t1, 0), jxx: pick(t1, 1), jyy: pick(t1, 2), jxy: pick(t1, 3) };
}
/** The assemble pass's arithmetic at a texel: { h, sx, sy (the slopes at the point the sway moves it to), jac (the sway's Jacobian), dx, dy (the sway, m) }. */
export function assembleTexel(f, o) {
  const A = 1 + CHOP * f.jxx[o], D = 1 + CHOP * f.jyy[o], B = CHOP * f.jxy[o], det = A * D - B * B, dc = det > 0.2 ? det : 0.2;
  return { h: f.h[o], sx: (D * f.sx[o] - B * f.sy[o]) / dc, sy: (-B * f.sx[o] + A * f.sy[o]) / dc, jac: det, dx: CHOP * f.dx[o], dy: CHOP * f.dy[o] };
}
