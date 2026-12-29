// The exterior's levels (src/models/glb/lod.js): chosen by size in the picture at the actual render scale (the handover's distances at the reference
// lens), a dithered crossfade in a band round each threshold, hysteresis, and never a switch to a level not on the card: the one on show stays, then the
// new one fades in by time (docs/DECISIONS.md: "No visible LOD popping").
import test from 'node:test';
import assert from 'node:assert/strict';
import { lodPick, LodFade, thresholdsOf, lodPx, GLB_LOD } from '../src/models/glb/lod.js';
import { GLB_FOCAL_REF } from '../src/models/glb/view.js';

const R = 600, T = thresholdsOf(R, [2000, 15000], GLB_FOCAL_REF);

test('the thresholds are the handover\'s distances at the reference lens; twice the render scale switches twice as far out', () => {
  assert.ok(Math.abs(T[0] - (GLB_FOCAL_REF * R) / 2000) < 1e-9);
  assert.equal(lodPick(lodPx(R, 1000, GLB_FOCAL_REF), T).lod, 0);
  assert.equal(lodPick(lodPx(R, 5000, GLB_FOCAL_REF), T).lod, 1);
  assert.equal(lodPick(lodPx(R, 30000, GLB_FOCAL_REF), T).lod, 2);
  assert.equal(lodPick(lodPx(R, 3000, GLB_FOCAL_REF * 2), T).lod, 0, 'at render scale 2, 3 km is still near');
});

test('a band round each threshold crossfades, the finer share rising smoothly with size', () => {
  let last = -1;
  for (let d = 2600; d >= 1500; d -= 25) {
    const p = lodPick(lodPx(R, d, GLB_FOCAL_REF), T), t = p.other != null ? p.t : p.lod === 0 ? 1 : 0;
    assert.ok(t >= last - 1e-12, `${d}: ${t} after ${last}`);
    last = t;
  }
  const mid = lodPick(T[0], T);
  assert.deepEqual([mid.lod, mid.other], [0, 1]);
  assert.ok(Math.abs(mid.t - 0.5) < 1e-9);
  assert.ok(GLB_LOD.band > 0);
});

test('hysteresis: a size that moves by less than the dead band keeps the last choice', () => {
  const a = lodPick(T[0] * 1.3, T), b = lodPick(T[0] * 1.3 * 0.99, T, a.px);
  assert.equal(b.px, a.px);
});

test('no level is switched to before it is on the card; then it fades in over GLB_LOD.fadeS, never popping', () => {
  const F = new LodFade(), ready = new Set([2]);
  const step = (px, dt = 1 / 60) => F.step(px, T, (i) => ready.has(i), dt);
  assert.deepEqual(step(T[1] * 0.2), { lod: 2 }, 'far: the far level');
  // flown in close at once: the near level is wanted but not ready: the far one stays
  assert.deepEqual(step(T[0] * 3), { lod: 2 });
  ready.add(0);
  const first = step(T[0] * 3);
  assert.deepEqual([first.lod, first.other], [0, 2]);
  assert.equal(first.t, 0, 'starts with none of the new level');
  let prev = 0, frames = 0, p;
  do { p = step(T[0] * 3); frames++; if (p.other != null) { assert.ok(p.t >= prev); prev = p.t; } } while (p.other != null && frames < 200);
  assert.deepEqual(p, { lod: 0 });
  assert.ok(Math.abs(frames / 60 - GLB_LOD.fadeS) < 0.1, `${frames} frames`);
});

test('through the band with both levels ready, the band\'s own crossfade is used, and the level on show follows the larger share', () => {
  const F = new LodFade(), all = () => true;
  F.step(T[0] * 2, T, all);
  const p = F.step(T[0] * 1.05, T, all);
  assert.deepEqual([p.lod, p.other], [0, 1]);
  assert.ok(p.t > 0.5);
  const q = F.step(T[0] * 0.9, T, all);
  assert.ok(q.t < 0.5);
  assert.equal(F.cur, 1);
  assert.deepEqual(F.step(T[0] * 0.5, T, all), { lod: 1 });
});

test('a level dropped while on show: the nearest ready one comes up at once rather than nothing', () => {
  const F = new LodFade(), ready = new Set([0, 1, 2]);
  F.step(T[0] * 3, T, (i) => ready.has(i));
  ready.delete(0);
  assert.deepEqual(F.step(T[0] * 3, T, (i) => ready.has(i)), { lod: 1 });
  ready.clear();
  assert.equal(F.step(T[0] * 3, T, () => false), null);
});
