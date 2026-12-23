// The wind sea's FFT on the graphics card (src/flight/sea-gfft.js, gpu-sea-fft-glsl.js): the card's passes, twinned in JS in the shader's own steps, against the processor's transform (sea-fft.js),
// which the flight stands on; and the frequencies quantized to the loop so float32 time is enough.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOcean, SEA_LOOP, loopOmega, CHOP, sampleWaves, PHYS_K } from '../src/flight/sea-fft.js';
import { gridTwin, assembleTexel, loopPhase, packSpectrum, stockham, fftStep } from '../src/flight/sea-gfft.js';
import { SEA_REV } from '../src/flight/sea.js';

const TAU = Math.PI * 2;
const sea = makeOcean({ Hs: 2.2, Tp: 7, dir: 0.6 }, 12, 9.81, 200, 41, 0.03);

test('every wind wave\'s frequency is a whole number of turns in the loop', () => {
  assert.equal(SEA_REV, 3);
  for (const c of sea.cascades) for (let o = 0; o < c.om.length; o++) {
    if (!(c.om[o] > 0)) continue;
    const n = (c.om[o] * SEA_LOOP) / TAU;
    assert.ok(Math.abs(n - Math.round(n)) < 1e-6, `${n}`);
  }
  assert.ok(loopOmega(1e-9) > 0);
});

test('a wrap of the loop is no seam, and the mission time\'s size costs nothing', () => {
  const c = sea.cascades[0], a = Float64Array.from(c.transform(12.25)[0]), b = Float64Array.from(c.transform(12.25 + SEA_LOOP * 958000)[0]);
  for (let o = 0; o < a.length; o += 97) assert.ok(Math.abs(a[o] - b[o]) < 1e-5, `${a[o]} ${b[o]}`);
  assert.ok(Math.abs(loopPhase(958022640) - (958022640 % 1000) / 1000) < 1e-12);
});

test('the Stockham passes are the inverse FFT (against the plain sum)', () => {
  const N = 8, src = new Float64Array(N * N * 4), out = new Float64Array(N * N * 4);
  for (let i = 0; i < src.length; i++) src[i] = Math.sin(i * 12.9898) * 0.5;
  let t = Float64Array.from(src), u = out;
  for (const axis of [0, 1]) for (let Ns = 1; Ns < N; Ns *= 2) { fftStep(t, u, N, Ns, axis); [t, u] = [u, t]; }
  for (const [x, y] of [[0, 0], [3, 5], [7, 1]]) {
    let re = 0, im = 0;
    for (let ky = 0; ky < N; ky++) for (let kx = 0; kx < N; kx++) {
      const a = (TAU * (kx * x + ky * y)) / N, o = (ky * N + kx) * 4;
      re += src[o] * Math.cos(a) - src[o + 1] * Math.sin(a); im += src[o] * Math.sin(a) + src[o + 1] * Math.cos(a);
    }
    assert.ok(Math.abs(t[(y * N + x) * 4] - re) < 1e-9 && Math.abs(t[(y * N + x) * 4 + 1] - im) < 1e-9);
  }
  assert.ok(stockham(5, 4, 16).i1 < 16);
});

test('the card\'s passes give the processor\'s fields, in float32 too', () => {
  const mt = 958022640.5;
  for (const c of sea.cascades) {
    const f = gridTwin(c, mt, true), B = c.transform(mt), h = Float64Array.from(B[0]), dx = Float64Array.from(B[1]), dy = Float64Array.from(B[2]);
    const J = c.jacobianAt(mt), sd = Math.sqrt(c.variance);
    let eh = 0, ed = 0, ej = 0;
    for (let o = 0; o < h.length; o++) {
      eh = Math.max(eh, Math.abs(f.h[o] - h[o])); ed = Math.max(ed, Math.abs(f.dx[o] - dx[o]), Math.abs(f.dy[o] - dy[o]));
      ej = Math.max(ej, Math.abs(assembleTexel(f, o).jac - J[o]));
    }
    assert.ok(eh < 2e-3 * sd + 1e-4, `height ${eh} (sd ${sd})`);
    assert.ok(ed < 2e-3 * sd + 1e-4, `sway ${ed}`);
    assert.ok(ej < 0.02, `jacobian ${ej}`);
  }
});

test('the surface the card draws is the one the flight stands on: the sway moved sideways, the heights at the points it moves them to', () => {
  const mt = 958022640, c = sea.cascades[0], f = gridTwin(c, mt), T = c.topWaves(PHYS_K[0]), N = c.N, out = [0, 0, 0, 1];
  // (at a lattice point u the card draws the height f.h at the world point u + lambda D(u): the flight's sample there is that height, from its biggest waves, close to it)
  let e = 0, n = 0;
  for (let o = 0; o < N * N; o += 431) {
    const i = o % N, j = (o / N) | 0, a = assembleTexel(f, o), x = i * c.texel + a.dx, y = j * c.texel + a.dy;
    sampleWaves(T, x, y, mt, out);
    e += (out[0] - a.h) ** 2; n++;
  }
  assert.ok(Math.sqrt(e / n) < 0.25 * Math.sqrt(c.variance), `rms ${Math.sqrt(e / n)}`);
});

test('the spectrum\'s texture holds each wave\'s turns', () => {
  const c = sea.cascades[1], A = packSpectrum(c);
  for (let o = 0; o < c.N * c.N; o += 13) assert.equal(A[o * 4 + 2], c.om[o] > 0 ? Math.round((c.om[o] * SEA_LOOP) / TAU) : 0);
});
