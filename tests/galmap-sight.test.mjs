// The galaxy map's camera on the picked star and its flat sight: the camera turns round the star (the view's middle on
// it), the grid 1 ly under it (on it at Sol) by the pick, not by where the view's been panned; the sight's ring on the
// grid, and over a star its brackets round the star's stem foot on the grid (see galmap-grid-sight.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapView, project } from '../src/flight/galview.js';
import { sightStep, flatSight, MAP_PICK_R } from '../src/flight/panels.js';

const size = { w: 426, h: 240 };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

test('the camera turns round the picked star, the grid 1 ly under it by the pick (Sol on it), wherever the view is panned', () => {
  const v = mapView({ focus: [10, 20, 30], yaw: 0, pitch: 0.5, dist: 26, drop: 1 }, size);
  assert.deepEqual(v.target, [10, 20, 30]);
  assert.ok(near(v.planeZ, 29) && near(v.center[2], 29));
  const q = project(v, v.target);
  assert.ok(near(q.x, v.cx) && near(q.y, v.cy), 'the star on the middle');
  // (panned close to Sol with a star picked: the grid stays 1 ly under; Sol picked: on it, wherever)
  assert.ok(near(mapView({ focus: [0.2, 0.1, 0], yaw: 0, pitch: 0.5, dist: 26, drop: 1 }, size).planeZ, -1));
  assert.ok(near(mapView({ focus: [4, 0, 0], yaw: 0, pitch: 0.5, dist: 26, drop: 0 }, size).planeZ, 0));
});

test("the view's middle meets the grid right where its ray does (the camera's geometry)", () => {
  const v = mapView({ focus: [10, 20, 30], yaw: 0.7, pitch: 0.6, dist: 12, drop: 1 }, size);
  const tt = (v.target[2] - v.planeZ) / -v.f[2], P = [v.target[0] + v.f[0] * tt, v.target[1] + v.f[1] * tt, v.planeZ];
  const q = project(v, P);
  assert.ok(near(q.x, v.cx, 1e-6) && near(q.y, v.cy, 1e-6), `(${q.x}, ${q.y}) against (${v.cx}, ${v.cy})`);
});

test("over a star the sight settles round the star's stem foot, on the grid; off any, back on the grid; A picks within the same reach", () => {
  assert.equal(MAP_PICK_R, 12);
  const cam = { dist: 26 }, star = { pos: [3, 4, 7] }, P0 = [0, 0, 6];
  let s;
  for (let t = 0; t <= 2000; t += 16) s = sightStep(cam, star, P0, 6, t);
  assert.ok(Math.hypot(s.P[0] - 3, s.P[1] - 4, s.P[2] - 6) < 1e-3 && s.k > 0.99, "round the star's foot on the grid, split into brackets");
  for (let t = 2016; t <= 4000; t += 16) s = sightStep(cam, null, P0, 6, t);
  assert.ok(Math.hypot(s.P[0], s.P[1], s.P[2] - 6) < 1e-3 && s.k < 0.01, 'back to the ring on the grid');
  // (drawn flat: every point of it at the height it's given)
  const zs = new Set();
  flatSight({ beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, set fillStyle(_) {}, set strokeStyle(_) {}, set globalAlpha(_) {} }, (p) => { zs.add(p[2]); return { x: p[0], y: p[1] }; }, [3, 4, 7], 0.5, 0.8, 1, [255, 255, 255]);
  assert.deepEqual([...zs], [7]);
});
