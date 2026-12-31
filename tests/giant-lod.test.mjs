// A giant's detail kept still on the world as the distance changes (src/flight/giant-lod.js; the owner's ripples in gravity cruise, 2026-12-30, docs/ripples/README.md).
// Checked on the shaders' float64 twins: the amplitude noise's level of detail runs on without a step through each octave and is the old noise where the pixel wants no coarser,
// its contrast held through a crossfade; the streaks' footprint filter changes nothing where the footprint is nil, nothing at its one-tap threshold, and takes away what a pixel
// cannot show; and the giant's shader carries these, with no noise whose size follows the pixel's km.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lodNoiseJs, vn3Js, streakOctJs, streakTapJs, STREAK_TAP0, STREAK_TAPS, STREAK_GLSL, LOD_NOISE_GLSL } from '../src/flight/giant-lod.js';
import { GIANT_FS } from '../src/flight/gpu-giant-glsl.js';
import { NT_KEY } from '../src/flight/gpu-giant.js';

const pts = Array.from({ length: 200 }, (_, i) => [Math.sin(i * 12.9898) * 4000, Math.cos(i * 78.233) * 4000, Math.sin(i * 3.7) * 2000]);

test('the amplitude noise at a continuous level of detail: the old noise where the pixel wants no coarser, no step at any octave', () => {
  const L0 = 250, o = [0.3, 0, -1.7];
  for (const P of pts) for (const Lw of [1, 100, 250]) assert.equal(lodNoiseJs(P, o, L0, Lw, 9), vn3Js(P[0] / L0 + o[0], P[1] / L0 + o[1], P[2] / L0 + o[2], 9) - 0.5, 'as it was close in');
  // (through each octave's edge, Lw = L0 * 2^K: from either side the same value; and small changes of Lw make small changes anywhere between)
  let worstEdge = 0, worstStep = 0;
  for (const P of pts) {
    for (const K of [1, 2, 3, 5]) { const e = L0 * 2 ** K; worstEdge = Math.max(worstEdge, Math.abs(lodNoiseJs(P, o, L0, e * (1 - 1e-9), 9) - lodNoiseJs(P, o, L0, e * (1 + 1e-9), 9))); }
    let last = lodNoiseJs(P, o, L0, L0, 9);
    for (let k = 1; k <= 400; k++) { const v = lodNoiseJs(P, o, L0, L0 * 2 ** (k / 100), 9); worstStep = Math.max(worstStep, Math.abs(v - last)); last = v; }
  }
  assert.ok(worstEdge < 1e-6, `no step at an octave's edge (${worstEdge})`);
  assert.ok(worstStep < 0.03, `a 0.7% change of the size the pixel wants moves the noise by at most ${worstStep.toFixed(4)} (of its 1.0 range)`);
});

test('the crossfade keeps the contrast: the spread mid-blend is the single octave\'s, not 0.7 of it', () => {
  const sd = (Lw) => { const v = pts.map((P) => lodNoiseJs(P, [0, 0, 0], 50, Lw, 4)); const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
  const one = sd(100), mid = sd(100 * Math.SQRT2);
  assert.ok(mid > one * 0.8 && mid < one * 1.25, `spread one octave ${one.toFixed(3)}, mid-blend ${mid.toFixed(3)}`);
});

test('the streaks\' footprint filter: the one sample at a nil footprint, no step at its one-tap threshold, smooth in the footprint', () => {
  let worst = 0, worstSmooth = 0;
  for (let i = 0; i < 400; i++) {
    const x = i * 0.137 - 20;
    for (const rg of [false, true]) {
      assert.deepEqual(streakOctJs(x, 0, 1031 * 21, rg, NT_KEY), streakTapJs(x, 1031 * 21, rg, NT_KEY));
      const a = streakOctJs(x, STREAK_TAP0 * 0.999, 1031 * 21, rg, NT_KEY), b = streakOctJs(x, STREAK_TAP0 * 1.001, 1031 * 21, rg, NT_KEY);
      worst = Math.max(worst, Math.abs(a[0] - b[0]));
      for (let w = 0.02; w < 1; w += 0.01) worstSmooth = Math.max(worstSmooth, Math.abs(streakOctJs(x, w, 7, rg, NT_KEY)[0] - streakOctJs(x, w + 0.01, 7, rg, NT_KEY)[0]));
    }
  }
  assert.ok(worst < 0.01, `the threshold's step ${worst.toFixed(5)} of the noise's 1.0 range`);
  assert.ok(worstSmooth < 0.03, `a 0.01-cell change of the footprint moves a streak by at most ${worstSmooth.toFixed(4)}`);
});

test('the filter takes away what a pixel cannot show: sampled a pixel apart, the finest streaks fold back less', () => {
  // (an octave whose cell is 1.5 pixels, sampled at each pixel: the one sample's pixel-to-pixel jitter is the fold-back; the filtered noise keeps far less of it)
  const jit = (wl) => { let s = 0, n = 0; for (let px = 0; px < 2000; px++) { const x = px / 1.5, a = streakOctJs(x, wl, 77, true, NT_KEY)[0], b = streakOctJs(x + 1 / 1.5, wl, 77, true, NT_KEY)[0]; s += Math.abs(a - b); n++; } return s / n; };
  const raw = jit(0), filt = jit(1 / 1.5);
  assert.ok(filt < raw * 0.75, `pixel-to-pixel change: one sample ${raw.toFixed(4)}, filtered ${filt.toFixed(4)}`);
});

test('the giant\'s shader carries the filter and the level of detail, and no noise sized by the pixel\'s km', () => {
  assert.ok(GIANT_FS.includes(STREAK_GLSL.trim()) && GIANT_FS.includes(LOD_NOISE_GLSL.trim()), 'the module\'s GLSL itself');
  assert.equal((GIANT_FS.match(/\blodNoise\(/g) || []).length, 3, 'its definition and the two calls (the band\'s air and the vortex\'s)');
  assert.ok(/streakOct\(chi \/ l, \(sw \* STREAK_FOOT\) \/ l/.test(GIANT_FS), 'each streak octave over the footprint');
  assert.ok(GIANT_FS.includes('abs(gxs) + abs(gys)'), 'the footprint from the label\'s change across the pixel');
  assert.ok(!/max\([^;]*kmPx \* 30\.0\)/.test(GIANT_FS), 'no lattice stretched to the pixel\'s km (the rings)');
  assert.ok(STREAK_TAPS >= 6 && STREAK_TAPS <= 16);
});
