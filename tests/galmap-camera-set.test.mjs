// The galaxy map's drawn star set is the camera's (CAMERA_SET_LY from its eye, in its frustum), not a slab round the grid; the bubbles'
// coarse pictures are scaled up smoothly (the silhouette a contour, not a staircase of blocks) and a still map's picture is worked out in bands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mapView, microTier, starAlpha, cubesInView, starField, starPriority, lumWeights, CAMERA_SET_LY, CAMERA_SET_HALF_Z, DEFAULT_YAW } from '../src/flight/galview.js';
// (2026-12-29: the bubble view removed with src/render/bubbles3d.js; its three tests here (the moving picture's ray steps, the coarse picture scaled up, the bands) retired)

const size = { w: 426, h: 240 }, cam = (dist, pitch, focus = [0, 0, 0]) => ({ focus, yaw: DEFAULT_YAW, pitch, dist, drop: 1 });

test('the camera set: within CAMERA_SET_LY of the eye in the frustum, whatever its height over the grid, none past it', () => {
  assert.equal(CAMERA_SET_LY, 150);
  assert.ok(Math.abs(microTier(151).depth - CAMERA_SET_LY) < 0.1 && microTier(100).depth === CAMERA_SET_LY);
  assert.equal(microTier(151).halfZ, CAMERA_SET_HALF_Z);
  const v = mapView(cam(151, 1.5), size), t = microTier(151), at = (k, side = 0) => v.C.map((c, i) => c + v.f[i] * k + v.r[i] * side);
  assert.ok(starAlpha(v, t, at(100)) > 0.99, 'a star 100 ly in front of a camera looking down from above: in, though it is 51 ly over the grid');
  assert.ok(at(100)[2] - v.planeZ > 40, 'sanity: well off the grid');
  assert.equal(starAlpha(v, t, at(microTier(151).depth + 5)), 0, 'past the set: out');
  assert.equal(starAlpha(v, t, at(100, 400)), 0, 'off to the side of the frustum: out');
  assert.ok(starAlpha(v, t, at(CAMERA_SET_LY - 10)) < starAlpha(v, t, at(100)), 'fading toward the set\'s edge');
});

test('top-down at 151 ly and tilted: the chosen stars are in front of the camera, nearest it first, not clustered at the grid', () => {
  for (const [dist, pitch] of [[151, 1.5], [200, 0.5]]) {
    const f = starField(MW1_SEED, data.space), v = mapView(cam(dist, pitch), size), t = microTier(dist);
    let chosen = [];
    for (let i = 0; i < 400 && (i < 2 || !f.complete); i++) chosen = f.update(v, t, { genMs: 50 });
    chosen = f.update(v, t);
    assert.ok(chosen.length > 500, `${dist}: ${chosen.length} chosen`);
    const eye = (s) => Math.hypot(...s.pos.map((x, i) => x - v.C[i]));
    assert.ok(chosen.every((s) => eye(s) <= t.depth + 12 + 1e-6), 'none past the set');
    const off = chosen.filter((s) => Math.abs(s.pos[2] - v.planeZ) > 30).length;
    assert.ok(off > chosen.length * 0.1, `${dist}: stars well off the grid are drawn (${off} of ${chosen.length})`);
    const cubes = cubesInView(v, t);
    const d2 = (q) => Math.hypot(...q.map((c, i) => (c + 0.5) * 20 - v.C[i]));
    assert.ok(d2(cubes[0]) <= d2(cubes[cubes.length - 1]), 'the cubes nearest the camera first');
  }
});

test('priority counts nearness from the point given: the camera\'s eye for the frustum', () => {
  const w = lumWeights(data.space.starClasses), s = (x) => ({ pos: [x, 0, 0], cls: 'G' });
  assert.ok(starPriority(s(10), [0, 0, 0], 1, w, 50) > starPriority(s(100), [0, 0, 0], 1, w, 50));
  assert.ok(starPriority(s(100), [90, 0, 0], 1, w, 50) > starPriority(s(10), [90, 0, 0], 1, w, 50));
});
