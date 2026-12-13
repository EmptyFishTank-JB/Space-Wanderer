// The galaxy map's drawn star set is the camera's (CAMERA_SET_LY from its eye, in its frustum), not a slab round the grid; the bubbles'
// coarse pictures are scaled up smoothly (the silhouette a contour, not a staircase of blocks) and a still map's picture is worked out in bands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mapView, microTier, starAlpha, cubesInView, starField, starPriority, lumWeights, CAMERA_SET_LY, CAMERA_SET_HALF_Z, DEFAULT_YAW } from '../src/flight/galview.js';
import { buildScene, renderScene, nextStep, BUBBLE_MS, BUBBLE_HARD_MS } from '../src/render/bubbles3d.js';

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

test('a moving picture keeps step 2 up to BUBBLE_HARD_MS before going to 3 (the old rule where no limit is given)', () => {
  assert.equal(nextStep(2, BUBBLE_MS + 5), 3);
  assert.equal(nextStep(2, BUBBLE_MS + 5, BUBBLE_MS, BUBBLE_HARD_MS), 2);
  assert.equal(nextStep(2, BUBBLE_HARD_MS + 1, BUBBLE_MS, BUBBLE_HARD_MS), 3);
  assert.equal(nextStep(1, BUBBLE_MS + 5, BUBBLE_MS, BUBBLE_HARD_MS), 2);
});

const W = 320, H = 180, view = { x0: 0, y0: 18, x1: 212, y1: 162 }, COLS = [[255, 205, 110], [120, 200, 255]];
const camAt = (C, at) => { const d = at.map((v, i) => v - C[i]), l = Math.hypot(...d), f = d.map((x) => x / l); let r = [f[1], -f[0], 0]; const rl = Math.hypot(...r); r = r.map((x) => x / rl); const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; return { C, f, r, u, cx: 106, cy: 90, foc: 184 }; };
const spheres = [{ pos: [0, 0, 0], r: 4, fi: 0 }, { pos: [5, 2, 1], r: 3, fi: 1 }, { pos: [-4, 3, -1], r: 2.4, fi: 0 }];
const render = (step, rows) => { const out = new Uint8ClampedArray(W * H * 4), sc = buildScene(spheres, COLS, camAt([2, -26, 9], [0, 0, 0]), { w: W, h: H }, view, {}); if (rows) for (const r of rows) renderScene(sc, 1, out, step, r); else renderScene(sc, 1, out, step); return out; };

test('a coarse picture is scaled up smoothly: inside a bubble the 3x3 blocks are not flat, and the covered area is the fine picture\'s within 8%', () => {
  const fine = render(1), c3 = render(3), c2 = render(2);
  const cover = (o) => { let n = 0; for (let i = 3; i < o.length; i += 4) if (o[i]) n++; return n; };
  assert.ok(Math.abs(cover(c3) - cover(fine)) < cover(fine) * 0.08, `${cover(c3)} against ${cover(fine)}`);
  assert.ok(Math.abs(cover(c2) - cover(fine)) < cover(fine) * 0.05);
  // the nearest upscale makes each 3x3 block (from the window's corner) one color; the smooth one does not
  let blocks = 0, flat = 0;
  for (let by = view.y0; by + 3 <= view.y1; by += 3) for (let bx = 0; bx + 3 <= view.x1; bx += 3) {
    let all = true, same = true; const k0 = (by * W + bx) * 4;
    for (let y = by; y < by + 3; y++) for (let x = bx; x < bx + 3; x++) { const k = (y * W + x) * 4; if (!c3[k + 3]) all = false; else if (c3[k] !== c3[k0] || c3[k + 1] !== c3[k0 + 1] || c3[k + 2] !== c3[k0 + 2] || c3[k + 3] !== c3[k0 + 3]) same = false; }
    if (all) { blocks++; if (same) flat++; }
  }
  assert.ok(blocks > 100 && flat < blocks * 0.5, `${flat} flat of ${blocks} covered blocks`);
});

test('a picture drawn in pixel-row bands is the whole picture, byte for byte (step 1)', () => {
  const whole = render(1), bands = [];
  for (let y = view.y0; y < view.y1; y += 7) bands.push({ from: y, to: y + 7 });
  assert.deepEqual(render(1, bands), whole);
});
