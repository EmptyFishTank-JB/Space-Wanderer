// The galaxy map's movement-mode arrows: the fade's timing, how many the mode shows, and the plane arrows turning with the camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapView, project } from '../src/flight/galview.js';
import { ARROW_HOLD, ARROW_FADE, arrowFade, arrowStep, arrowCount, planeDirs, arrowShapes, arrowHits } from '../src/flight/maparrows.js';

test('the arrows are held, then fade out over the fade time, eased and never rising again', () => {
  assert.equal(ARROW_HOLD, 2.5);
  assert.equal(ARROW_FADE, 0.8);
  assert.equal(arrowFade(0), 1);
  assert.equal(arrowFade(2.49), 1);
  assert.equal(arrowFade(ARROW_HOLD + ARROW_FADE), 0);
  assert.equal(arrowFade(10), 0);
  assert.ok(Math.abs(arrowFade(ARROW_HOLD + ARROW_FADE / 2) - 0.5) < 1e-9, 'half way: half');
  let last = 1;
  for (let a = 2.4; a < 3.5; a += 0.01) { const v = arrowFade(a); assert.ok(v <= last + 1e-12); last = v; }
});

test('they are called up on the first frame and whenever the mode toggles, and only then', () => {
  const st = {};
  assert.equal(arrowStep(st, false, 1000), 1, 'the map opens: shown');
  assert.equal(arrowStep(st, false, 1000 + 2000), 1);
  assert.equal(arrowStep(st, false, 1000 + 3300), 0, 'faded out');
  assert.equal(arrowStep(st, false, 1000 + 9000), 0, 'and stay out while nothing changes');
  assert.equal(arrowStep(st, true, 1000 + 9100), 1, 'the mode toggles: back at full');
  assert.equal(arrowStep(st, true, 1000 + 9100 + 3000), arrowFade(3));
  assert.equal(arrowStep(st, false, 1000 + 20000), 1, 'and toggled back');
});

test('the mode picks four arrows over the plane, two up and down', () => {
  assert.equal(arrowCount(false), 4);
  assert.equal(arrowCount(true), 2);
  const v = mapView({ focus: [0, 0, 0], yaw: 0.4, pitch: 0.7, dist: 26, drop: 1 }, { w: 426, h: 240 }), P = [v.target[0], v.target[1], v.planeZ];
  const proj = (p) => project(v, p);
  assert.equal(arrowShapes(proj, P, false, 0.4, 1, 10).length, 4);
  const up = arrowShapes(proj, P, true, 0.4, 1, 10);
  assert.equal(up.length, 2);
  assert.ok(up[0].tip.y < up[0].base.y && up[1].tip.y > up[1].base.y, 'one up the screen, one down');
});

test("the plane arrows lie on the grid and their directions follow the camera's yaw (and foreshorten with its pitch)", () => {
  for (const yaw of [0, 0.5, 1.3, 2.9, -2]) {
    const d = Object.fromEntries(planeDirs(yaw));
    assert.ok(Math.hypot(d.up[0] - -Math.sin(yaw), d.up[1] - Math.cos(yaw)) < 1e-12, 'forward as the map steps it');
    assert.ok(Math.hypot(d.right[0] - Math.cos(yaw), d.right[1] - Math.sin(yaw)) < 1e-12);
    assert.ok(Math.abs(d.up[0] * d.right[0] + d.up[1] * d.right[1]) < 1e-12 && Math.abs(d.up[0] + d.down[0]) < 1e-12);
    const pitch = 0.9, v = mapView({ focus: [0, 0, 0], yaw, pitch, dist: 26, drop: 1 }, { w: 426, h: 240 }), P = [v.target[0], v.target[1], v.planeZ];
    const zs = new Set();
    const sh = Object.fromEntries(arrowShapes((p) => { zs.add(p[2]); return project(v, p); }, P, false, yaw, 1, 10).map((a) => [a.name, a]));
    assert.deepEqual([...zs], [P[2]], 'every point on the grid');
    // (forward goes up the screen, back down, left and right across it, at any yaw)
    assert.ok(sh.up.tip.y < sh.up.base.y && sh.down.tip.y > sh.down.base.y);
    assert.ok(sh.right.tip.x > sh.right.base.x && sh.left.tip.x < sh.left.base.x);
    // (each arrow points where the grid point it stands for projects: its tip is the base's step along the direction)
    const dir = d.right, q0 = project(v, [P[0] + dir[0] * 3, P[1] + dir[1] * 3, P[2]]), q1 = project(v, [P[0] + dir[0] * 4, P[1] + dir[1] * 4, P[2]]);
    const ang = (x, y) => Math.atan2(y, x), got = ang(sh.right.tip.x - sh.right.base.x, sh.right.tip.y - sh.right.base.y), want = ang(q1.x - q0.x, q1.y - q0.y);
    assert.ok(Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want))) < 1e-6, 'along the grid direction as projected');
  }
  // the grid turns under a turning camera: the same world axis's arrow would point elsewhere; the arrows' world directions do turn
  const a = Object.fromEntries(planeDirs(0)).right, b = Object.fromEntries(planeDirs(Math.PI / 2)).right;
  assert.ok(Math.abs(a[0] - 1) < 1e-12 && Math.abs(b[1] - 1) < 1e-12, 'a quarter turn of the camera turns them a quarter');
});

test('an arrow is clear of a name box or not', () => {
  const a = { base: { x: 10, y: 10 }, tip: { x: 20, y: 10 }, wings: [{ x: 17, y: 8 }, { x: 17, y: 12 }] };
  assert.ok(arrowHits(a, [18, 5, 20, 7]));
  assert.ok(!arrowHits(a, [30, 5, 20, 7]));
});
