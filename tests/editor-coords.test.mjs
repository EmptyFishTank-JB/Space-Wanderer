// The editor's coordinates (src/editor/coords.js): positions and angles typed in, rounded to the chosen tolerance;
// a drag snapped to the snap increment; the snap nudge, which moves by exactly the increment and rounds nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOLERANCES, ANGLE_STEPS, roundTo, decimalsOf, getPosition, setPosition, getAngles, setAngles, moveBy, beginDrag, dragTo, nudge } from '../src/editor/coords.js';
import { createDesign, addPrimitive, addObject, getObject, worldPosition } from '../src/editor/design.js';
import { qAxisAngle, qFromEuler, DEG, dist } from '../src/editor/vec.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearv = (a, b, tol = 1e-9) => a.forEach((v, i) => near(v, b[i], tol));

test('the tolerances and angle steps to choose from, and rounding to them with no float noise', () => {
  assert.deepEqual(TOLERANCES, [1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001]);
  assert.deepEqual(ANGLE_STEPS, [15, 5, 1, 0.1]);
  assert.deepEqual(TOLERANCES.map(decimalsOf), [0, 1, 1, 2, 2, 3, 3]);
  const v = 1.23456;
  assert.deepEqual(TOLERANCES.map((t) => roundTo(v, t)), [1, 1, 1.2, 1.25, 1.23, 1.235, 1.235]);
  assert.equal(roundTo(0.1 + 0.2, 0.001), 0.3);
  assert.equal(roundTo(0.35, 0.1), 0.4, 'a half goes away from zero');
  assert.equal(roundTo(-0.35, 0.1), -0.4);
  assert.equal(roundTo(-0.25, 0.5), -0.5);
  assert.equal(roundTo(-0.0001, 0.01), 0, 'no negative zero');
  assert.equal(roundTo(47, 15), 45);
  assert.equal(roundTo(12.345, 0.1), 12.3);
  assert.equal(roundTo(7.77, 0), 7.77, 'no step, no rounding');
});

test("a position typed in, rounded to the tolerance: in world space under a turned parent, or in the parent's", () => {
  const d = createDesign();
  const p = addObject(d, { name: 'Parent', transform: { position: [5, 0, 0], rotation: qAxisAngle([0, 0, 1], 0.6) } });
  const a = addPrimitive(d, 'box', {}, { parent: p, transform: { position: [0.3, 0.2, 0.1] } });
  const z = getPosition(d, a)[2];
  const set = setPosition(d, a, [1.23456, '', -0.5249], { tolerance: 0.05 });
  assert.deepEqual([set[0], set[2]], [1.25, -0.5]);
  near(set[1], getPosition(d, a)[1]);
  nearv(worldPosition(d, a), [1.25, set[1], -0.5]);
  assert.notEqual(z, -0.5);
  // in the parent's frame: the transform's own numbers
  setPosition(d, a, [0.123456, null, 2], { tolerance: 0.001, space: 'local' });
  assert.deepEqual(getObject(d, a).transform.position.map((v, k) => (k === 1 ? 0 : v)), [0.123, 0, 2]);
  assert.deepEqual(getPosition(d, a, { space: 'local' })[0], 0.123);
  assert.throws(() => setPosition(d, a, ['x', 0, 0]), /a number/);
  // an offset typed in, rounded the same way
  const b = addPrimitive(d, 'box');
  assert.deepEqual(moveBy(d, [b], [0.333, 1.07, 0], { tolerance: 0.1 }), [0.3, 1.1, 0]);
  nearv(worldPosition(d, b), [0.3, 1.1, 0]);
});

test('angles typed in, rounded to the step; read back as they were set', () => {
  const d = createDesign(), a = addPrimitive(d, 'box');
  assert.deepEqual(setAngles(d, a, [12.34, null, 97.6], { step: 5 }), [10, 0, 100]);
  nearv(getAngles(d, a), [10, 0, 100]);
  nearv(getObject(d, a).transform.rotation, qFromEuler([10 * DEG, 0, 100 * DEG]), 1e-12);
  assert.deepEqual(setAngles(d, a, [null, 33.33, null], { step: 0.1 }), [10, 33.3, 100]);
  nearv(getAngles(d, a), [10, 33.3, 100]);
  setAngles(d, a, [0, 0, 47], { step: 15 });
  nearv(getAngles(d, a), [0, 0, 45]);
});

test('the snap nudge: exactly the increment along the axis of the chosen space, nothing rounded', () => {
  const d = createDesign(), a = addPrimitive(d, 'box', {}, { transform: { position: [0.123, 0, 0] } });
  nudge(d, [a], { axis: 'x', step: 0.5 });
  assert.deepEqual(getPosition(d, a), [0.623, 0, 0]);
  nudge(d, [a], { axis: 'x', sign: -1, step: 0.5 });
  assert.deepEqual(getPosition(d, a), [0.123, 0, 0]);
  for (let i = 0; i < 10; i++) nudge(d, [a], { axis: 'z', step: 0.1 });
  assert.deepEqual(getPosition(d, a), [0.123, 0, 1], 'ten nudges of 0.1 are 1, no drift');
  // along its own X, turned 30°: as far as the increment, along that line
  getObject(d, a).transform.rotation = qAxisAngle([0, 0, 1], 30 * DEG);
  const before = worldPosition(d, a);
  nudge(d, [a], { axis: 'x', step: 0.25, space: 'object' });
  near(dist(before, worldPosition(d, a)), 0.25);
  nearv(worldPosition(d, a), [0.123 + 0.25 * Math.cos(30 * DEG), 0.25 * Math.sin(30 * DEG), 1]);
  // along the camera's up (its given up leaning; made square to its right)
  const was = worldPosition(d, a), h = 0.05 * Math.SQRT1_2;
  nudge(d, [a], { axis: 'y', step: 0.05, space: 'camera', camera: { right: [0, 1, 0], up: [1, 0, 1] } });
  nearv(worldPosition(d, a), [was[0] + h, was[1], was[2] + h]);
  assert.throws(() => nudge(d, [a], { axis: 'x', step: 0 }), /more than zero/);
});

test('a drag snapped to the increment: whole steps from where it began, or onto the grid; let go unsnapped', () => {
  const d = createDesign();
  const a = addPrimitive(d, 'box', {}, { transform: { position: [0.13, 0, 0] } }), b = addPrimitive(d, 'box', {}, { transform: { position: [1, 1, 0] } });
  const drag = beginDrag(d, [a, b]);
  assert.deepEqual(dragTo(d, drag, [0.37, 0.12, 0], { step: 0.25 }), [0.25, 0, 0]);
  nearv(worldPosition(d, a), [0.38, 0, 0]);
  nearv(worldPosition(d, b), [1.25, 1, 0]);
  // onto the grid: the first object's origin lands on it, along the axes the drag moves on
  dragTo(d, drag, [0.4, 0, 0], { step: 0.25, mode: 'grid' });
  nearv(worldPosition(d, a), [0.5, 0, 0]);
  nearv(worldPosition(d, b), [1.37, 1, 0]);
  // unsnapped: as dragged
  dragTo(d, drag, [0.01, 0.02, 0.03]);
  nearv(worldPosition(d, a), [0.14, 0.02, 0.03]);
  // in an object's own axes
  getObject(d, a).transform.rotation = qAxisAngle([0, 0, 1], 90 * DEG);
  const own = beginDrag(d, [a], { space: 'object' });
  dragTo(d, own, [0, 0.3, 0], { step: 0.25 });
  nearv(worldPosition(d, a), [0.14, 0.27, 0.03]);
});
