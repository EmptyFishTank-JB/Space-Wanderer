// The galaxy map's processor-path speed-ups (docs/galmap-perf/): the haze raster's per-texel tables give exactly the sums the plain loop does, the fill cache
// makes a set's keys once while the set stands (and still hands back the stale fill), and the benchmark's map scene keeps its star records (it rebuilt
// them every frame, a whole system profile each for the settled stars: 70% of the 200 ms the scene took) like the game's own map does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildHaze, rasterHaze, ACC, STRIDE, HAZE_DN, HAZE_Q, HAZE_NEAR } from '../src/render/haze.js';
import { FillCache } from '../src/render/bubblefill.js';

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 0, x1: W, y1: H };
const COLS = [[255, 205, 110], [120, 200, 255]];
const cam = (C = [-30, 0, 0]) => ({ C, f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1], cx: 160, cy: 90, foc: 184 });
const spheres = [];
for (let i = 0; i < 60; i++) spheres.push({ pos: [Math.sin(i * 1.7) * 14, Math.cos(i * 2.3) * 20, Math.sin(i * 0.9) * 6], r: 1.2 + (i % 5) * 0.4, fi: i % 2 });

/** The raster as it was before the per-texel tables: a and its root worked out inside the loop for every sphere. */
function referenceRaster(sc) {
  const { bw, bh, S } = sc.dims, { cx, cy, foc } = sc.cam, inst = sc.inst, n = sc.n, invDN = 1 / HAZE_DN, acc = new Float32Array(bw * bh * ACC);
  const sxs = new Float64Array(bw), sys = new Float64Array(bh);
  for (let i = 0; i < bw; i++) sxs[i] = ((i + 0.5) * S - cx) / foc;
  for (let j = 0; j < bh; j++) sys[j] = ((j + 0.5) * S - cy) / foc;
  for (let e = 0; e < n; e++) {
    const o = e * STRIDE, mf = inst[o], mr = inst[o + 1], mu = inst[o + 2], r = inst[o + 3], ir2 = 1 / (r * r);
    const i0 = inst[o + 4], j0 = inst[o + 5], i1 = inst[o + 6], j1 = inst[o + 7], cr = inst[o + 8], cg = inst[o + 9], cb = inst[o + 10], cw = inst[o + 11];
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const sx = sxs[i], sy = sys[j], a = 1 + sx * sx + sy * sy, bq = mf + sx * mr - sy * mu;
      const c0 = -mr * sy - mu * sx, c1 = mu + mf * sy, c2 = mf * sx - mr, w = 1 - ((c0 * c0 + c1 * c1 + c2 * c2) / a) * ir2;
      if (w <= 0) continue;
      const h = r * Math.sqrt(w), na = Math.sqrt(a);
      let u0 = HAZE_NEAR * na - bq / na;
      if (u0 < -h) u0 = -h;
      if (u0 >= h) continue;
      const x = ((2 / 3) * w * h - (w * u0 - (u0 * u0 * u0 * ir2) / 3)) * invDN, x2 = x * x, wq = (HAZE_Q === 1 ? x : x2) * cw, k = (j * bw + i) * ACC;
      acc[k] += wq * cr; acc[k + 1] += wq * cg; acc[k + 2] += wq * cb; acc[k + 3] += wq; acc[k + 4] += x2 * x2;
    }
  }
  return acc;
}

test('the haze raster with per-texel tables is the plain loop, to the last bit', () => {
  for (const C of [[-30, 0, 0], [-8, 3, 1], [-60, -5, 2]]) {
    const sc = buildHaze(spheres, COLS, cam(C), size, view, {}), a = rasterHaze(sc), b = referenceRaster(sc);
    assert.ok(sc.n > 10);
    assert.equal(a.length, b.length);
    for (let k = 0; k < a.length; k++) assert.equal(a[k], b[k], `texel sum ${k}`);
  }
});

test('the haze raster reuses a given accumulation (cleared first) and gives the same sums', () => {
  const sc = buildHaze(spheres, COLS, cam(), size, view, {}), first = rasterHaze(sc), again = rasterHaze(sc, first);
  assert.equal(again, first);
  assert.deepEqual(Array.from(again), Array.from(referenceRaster(sc)));
});

test('the fill cache makes the sphere set\'s keys once while the set stands, and still shows the stale fill', () => {
  const set = (n) => Array.from({ length: n }, (_, i) => ({ pos: [i * 2, (i % 3) * 2, 0], r: 1.5, fi: i % 2 }));
  const cache = new FillCache(4, 3), A = set(40), calls = [], real = FillCache.keys;
  FillCache.keys = (s) => { calls.push(s.length); return real(s); };
  try {
    cache.budget = 1e12; // (the first fill: all at once)
    const first = cache.request(A, 1.2);
    assert.ok(first, 'the fill of a still set');
    calls.length = 0;
    cache.budget = 4;
    const B = A.slice(0, 39).concat([{ pos: [90, 90, 0], r: 1.5, fi: 0 }]); // (a turning camera: one star out, one in: 97% the same)
    for (let i = 0; i < 2; i++) cache.request(B, 1.2); // (not yet stable: held, the stale fill shown)
    assert.equal(cache.stale, true, 'the last fill is shown while the new set settles');
    assert.equal(calls.length, 1, 'the set\'s keys made once for two requests of one set');
    cache.request(set(8), 1.2); // (a different set: its own keys)
    assert.ok(calls.length <= 2);
  } finally { FillCache.keys = real; }
});

test('the benchmark\'s map scene keeps each star\'s record (as the game\'s map does), and says why', () => {
  const src = readFileSync(new URL('../src/bench/live.js', import.meta.url), 'utf8');
  const at = src.indexOf('async function buildMap');
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf('const BUILDERS'));
  assert.match(body, /const recs = new Map\(\)/);
  assert.match(body, /recs\.get\(s\.id\)/);
  assert.match(body, /recs\.set\(s\.id, r\)/);
  assert.ok(body.lastIndexOf('systemProfile(') > body.indexOf('const recMake'), 'the profile is worked out inside the record\'s one-time make');
});
