// The galaxy map's movement-mode arrows: the fade's timing, how many the mode shows, and the plane arrows turning with the camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapView, project } from '../src/flight/galview.js';
import { ARROW_HOLD, ARROW_FADE, arrowFade, arrowStep, arrowCount, planeDirs, arrowShapes, arrowShaft, arrowHits, arrowColor } from '../src/flight/maparrows.js';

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
  assert.equal(arrowShapes(proj, P, false, 1, 10).length, 4);
  const up = arrowShapes(proj, P, true, 1, 10);
  assert.equal(up.length, 2);
  assert.ok(up[0].tip.y < up[0].base.y && up[1].tip.y > up[1].base.y, 'one up the screen, one down');
});

test("the plane arrows lie on the grid along the world's X and Y, so their projected directions turn with the camera's yaw", () => {
  // (planeDirs are the world axes, whatever the camera's yaw)
  const d = Object.fromEntries(planeDirs());
  assert.deepEqual([d['+x'], d['-x'], d['+y'], d['-y']], [[1, 0], [-1, 0], [0, 1], [0, -1]]);
  const ang = (x, y) => Math.atan2(y, x), turn = [];
  for (const yaw of [0, 0.5, 1.3, 2.9, -2]) {
    const pitch = 0.9, v = mapView({ focus: [0, 0, 0], yaw, pitch, dist: 26, drop: 1 }, { w: 426, h: 240 }), P = [v.target[0], v.target[1], v.planeZ];
    const zs = new Set();
    const sh = Object.fromEntries(arrowShapes((p) => { zs.add(p[2]); return project(v, p); }, P, false, 1, 10).map((a) => [a.name, a]));
    assert.deepEqual([...zs], [P[2]], 'every point on the grid');
    // (each arrow points where its world axis projects: tip minus base is the projected step along +X, +Y, ...)
    for (const [name, dir] of planeDirs()) {
      const q0 = project(v, [P[0] + dir[0] * 3, P[1] + dir[1] * 3, P[2]]), q1 = project(v, [P[0] + dir[0] * 4, P[1] + dir[1] * 4, P[2]]);
      const got = ang(sh[name].tip.x - sh[name].base.x, sh[name].tip.y - sh[name].base.y), want = ang(q1.x - q0.x, q1.y - q0.y);
      assert.ok(Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want))) < 1e-6, `${name} along the grid direction as projected`);
    }
    turn.push(ang(sh['+x'].tip.x - sh['+x'].base.x, sh['+x'].tip.y - sh['+x'].base.y));
  }
  // (the +X arrow's screen direction changes as the yaw does: it is not camera-relative)
  assert.ok(Math.abs(turn[0] - turn[1]) > 0.1 && Math.abs(turn[0] - turn[2]) > 0.1, 'the arrows turn on the screen with the camera');
});

test("the Z arrows' projected directions match the projected world Z", () => {
  for (const [yaw, pitch] of [[0, 0.9], [1.1, 0.5], [-2, 1.2]]) {
    const v = mapView({ focus: [0, 0, 0], yaw, pitch, dist: 26, drop: 1 }, { w: 426, h: 240 }), P = [v.target[0], v.target[1], v.planeZ];
    const c = project(v, P), up = project(v, [P[0], P[1], P[2] + 1]), want = Math.atan2(up.y - c.y, up.x - c.x);
    const z = Object.fromEntries(arrowShapes((p) => project(v, p), P, true, 1, 10).map((a) => [a.name, a]));
    const got = Math.atan2(z['+z'].tip.y - z['+z'].base.y, z['+z'].tip.x - z['+z'].base.x);
    assert.ok(Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want))) < 1e-6, '+Z along the projected Z');
    assert.ok(Math.abs(Math.atan2(z['-z'].tip.y - z['-z'].base.y, z['-z'].tip.x - z['-z'].base.x) - got) > 3, '-Z the opposite way');
  }
});

test("a shaft's alpha rises from the center (the sight) outward to the head", () => {
  const pieces = arrowShaft({ base: { x: 10, y: 10 }, tip: { x: 40, y: 10 }, wings: [] });
  assert.ok(pieces.length >= 2);
  for (let i = 1; i < pieces.length; i++) assert.ok(pieces[i][4] > pieces[i - 1][4], 'brighter outward');
  assert.ok(pieces[0][4] < 0.5 && pieces.at(-1)[4] === 1 && pieces[0][0] === 10 && pieces.at(-1)[2] === 40, 'faint at the sight, full at the head');
});

test('an arrow is clear of a name box or not', () => {
  const a = { base: { x: 10, y: 10 }, tip: { x: 20, y: 10 }, wings: [{ x: 17, y: 8 }, { x: 17, y: 12 }] };
  assert.ok(arrowHits(a, [18, 5, 20, 7]));
  assert.ok(!arrowHits(a, [30, 5, 20, 7]));
});

// (added with the axis colors: +X light red, +Y light green, the other four the sight's)
test('the arrows are colored by axis: +X light red, +Y light green, the rest the sight\'s', () => {
  const sight = [120, 140, 130];
  // (the user swapped them: +X light green, +Y light red)
  assert.deepEqual(arrowColor('+x', sight), [150, 240, 150]);
  assert.deepEqual(arrowColor('+y', sight), [255, 140, 140]);
  for (const n of ['-x', '-y', '+z', '-z']) assert.equal(arrowColor(n, sight), sight);
});
