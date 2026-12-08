// The editor's transforms (src/editor/transform.js): moving, turning about X, Y or Z in world, object or camera
// space about a pivot (each object's origin, the selection's center, the world origin), scaling and mirroring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDesign, addPrimitive, addObject, getObject, worldMatrix, worldPosition, setParent, groupObjects } from '../src/editor/design.js';
import { moveObjects, rotateObjects, scaleObjects, mirrorObjects, axisVector, cameraBasis, objectBasis, pivotPoint } from '../src/editor/transform.js';
import { worldFaces, selectionCenter } from '../src/editor/scene.js';
import { m4Column, m4Det, qAxisAngle, qRotate, DEG, dot, sub, norm } from '../src/editor/vec.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearv = (a, b, tol = 1e-9) => a.forEach((v, i) => near(v, b[i], tol));
const col = (d, id, k) => norm(m4Column(worldMatrix(d, id), k));

test("moving: by a delta in world space, along an object's own axes, along the camera's", () => {
  const d = createDesign(), a = addPrimitive(d, 'box', {}, { transform: { position: [1, 2, 3] } });
  moveObjects(d, [a], [0.5, 0, -1]);
  assert.deepEqual(worldPosition(d, a), [1.5, 2, 2]);
  // turned 90° about Z, its own X is the world's Y
  getObject(d, a).transform.rotation = qAxisAngle([0, 0, 1], 90 * DEG);
  moveObjects(d, [a], [2, 0, 0], { space: 'object' });
  nearv(worldPosition(d, a), [1.5, 4, 2]);
  // a camera looking down the world's −X: its right the world's +Y, its up +Z, its z (toward the viewer) +X
  const camera = { right: [0, 1, 0], up: [0, 0, 1] };
  nearv(cameraBasis(camera)[2], [1, 0, 0]);
  moveObjects(d, [a], [1, 1, 1], { space: 'camera', camera });
  nearv(worldPosition(d, a), [2.5, 5, 3]);
  assert.throws(() => moveObjects(d, [a], [1, 0, 0], { space: 'camera' }), /camera's right and up/);
});

test("turning about X, Y or Z in world space: about the world origin, the selection's center, each object's own", () => {
  const d = createDesign();
  const a = addPrimitive(d, 'box', {}, { transform: { position: [2, 0, 0] } }), b = addPrimitive(d, 'box', {}, { transform: { position: [4, 0, 0] } });
  rotateObjects(d, [a], { axis: 'z', angle: 90, space: 'world', pivot: 'world' });
  nearv(worldPosition(d, a), [0, 2, 0]);
  nearv(col(d, a, 0), [0, 1, 0]);
  // about the selection's center (3, 1, 0 between them now): a half turn swaps them round it
  const c = selectionCenter(d, [a, b]);
  rotateObjects(d, [a, b], { axis: 'z', angle: 180, pivot: 'center' });
  nearv(selectionCenter(d, [a, b]), c);
  nearv(worldPosition(d, a), [2 * c[0] - 0, 2 * c[1] - 2, 0]);
  nearv(worldPosition(d, b), [2 * c[0] - 4, 2 * c[1] - 0, 0]);
  // about each one's own origin: they stay put, only turn
  const pa = worldPosition(d, a), pb = worldPosition(d, b), z0 = col(d, b, 2);
  rotateObjects(d, [a, b], { axis: 'x', angle: 30, pivot: 'origin' });
  nearv(worldPosition(d, a), pa); nearv(worldPosition(d, b), pb);
  nearv(col(d, b, 2), qRotate(qAxisAngle([1, 0, 0], 30 * DEG), z0));
  assert.deepEqual(getObject(d, a).transform.scale, [1, 1, 1]);
  assert.deepEqual(pivotPoint(d, [a], 'world'), [0, 0, 0]);
  assert.equal(pivotPoint(d, [a], 'origin'), null);
});

test("turning in object space uses the object's own axis; in camera space the camera's", () => {
  const d = createDesign(), a = addPrimitive(d, 'wedge');
  rotateObjects(d, [a], { axis: 'z', angle: 90 });
  // now about its own X (the world's Y): its own X stays put, its own Y swings to the world's Z
  nearv(axisVector(d, a, 'x', 'object'), [0, 1, 0]);
  rotateObjects(d, [a], { axis: 'x', angle: 90, space: 'object' });
  nearv(col(d, a, 0), [0, 1, 0]);
  nearv(col(d, a, 1), [0, 0, 1]);
  // the same turn in world terms would have been about the world's Y
  const e = addPrimitive(d, 'wedge');
  rotateObjects(d, [e], { axis: 'z', angle: 90 });
  rotateObjects(d, [e], { axis: 'y', angle: 90, space: 'world' });
  nearv(worldMatrix(d, e), worldMatrix(d, a));
  // camera space: a camera looking along +Y (right +X, up +Z, toward the viewer −Y); its z turns about the world's −Y
  const f = addPrimitive(d, 'wedge'), g = addPrimitive(d, 'wedge'), camera = { right: [1, 0, 0], up: [0, 0, 1] };
  rotateObjects(d, [f], { axis: 'z', angle: 25, space: 'camera', camera });
  rotateObjects(d, [g], { axis: 'y', angle: -25, space: 'world' });
  nearv(worldMatrix(d, f), worldMatrix(d, g));
  // a tilted camera: its up turns about a slanted line through the pivot
  const cam2 = { right: [Math.SQRT1_2, Math.SQRT1_2, 0], up: [0, 0, 1] }, h = addPrimitive(d, 'box', {}, { transform: { position: [1, 0, 0] } });
  rotateObjects(d, [h], { axis: 'x', angle: 180, space: 'camera', camera: cam2, pivot: 'world' });
  nearv(worldPosition(d, h), [0, 1, 0]);
});

test("what's inside a moved group follows; a parent and its child chosen together move once; a child keeps its scale", () => {
  const d = createDesign();
  const a = addPrimitive(d, 'box', {}, { transform: { position: [1, 0, 0] } }), b = addPrimitive(d, 'box', {}, { transform: { position: [3, 0, 0] } });
  const g = groupObjects(d, [a, b]);
  nearv(worldPosition(d, g), [2, 0, 0]);
  rotateObjects(d, [g, a], { axis: 'z', angle: 90, pivot: 'origin' });
  nearv(worldPosition(d, a), [2, -1, 0]);
  nearv(worldPosition(d, b), [2, 1, 0]);
  moveObjects(d, [a, g], [0, 0, 1]);
  nearv(worldPosition(d, a), [2, -1, 1]);
  // a child of a turned, evenly scaled parent turned in world space: its scale kept exactly, its turn the world's on top
  const p = addObject(d, { name: 'Parent', transform: { rotation: qAxisAngle([1, 1, 0], 0.7), scale: [2, 2, 2] } });
  const c = addPrimitive(d, 'box', {}, { parent: p, transform: { position: [0.3, 0.1, 0], scale: [1, 0.5, 3] } });
  const x0 = col(d, c, 0);
  rotateObjects(d, [c], { axis: 'z', angle: 40, space: 'world' });
  assert.deepEqual(getObject(d, c).transform.scale, [1, 0.5, 3]);
  nearv(col(d, c, 0), qRotate(qAxisAngle([0, 0, 1], 40 * DEG), x0));
  // reparenting keeps it where it is
  const before = worldMatrix(d, c);
  setParent(d, c, null);
  nearv(worldMatrix(d, c), before);
});

test("scaling: by a factor along each object's axes; about the center their places spread", () => {
  const d = createDesign();
  const a = addPrimitive(d, 'box', {}, { transform: { position: [-1, 0, 0] } }), b = addPrimitive(d, 'box', {}, { transform: { position: [1, 0, 0] } });
  scaleObjects(d, [a, b], 2, { pivot: 'center' });
  nearv(worldPosition(d, a), [-2, 0, 0]);
  assert.deepEqual(getObject(d, b).transform.scale, [2, 2, 2]);
  scaleObjects(d, [a], [1, 0.5, 1]);
  assert.deepEqual(getObject(d, a).transform.scale, [2, 1, 2]);
  nearv(worldPosition(d, a), [-2, 0, 0]);
  assert.throws(() => scaleObjects(d, [a], 0), /other than zero/);
});

test('mirroring: across a plane through the pivot; the mirror in the scale, the faces still drawn outward', () => {
  const d = createDesign(), a = addPrimitive(d, 'wedge', {}, { transform: { position: [1, 2, 0], rotation: qAxisAngle([0, 0, 1], 0.3) } });
  mirrorObjects(d, [a], { axis: 'y', space: 'world', pivot: 'world' });
  nearv(worldPosition(d, a), [1, -2, 0]);
  assert.ok(m4Det(worldMatrix(d, a)) < 0);
  assert.equal(getObject(d, a).transform.scale.filter((v) => v < 0).length, 1);
  // every vertex is its mirror image
  const fs = worldFaces(d), c = worldPosition(d, a);
  for (const f of fs) assert.ok(dot(f.normal, sub(f.points.reduce((s, p) => s.map((v, k) => v + p[k] / f.points.length), [0, 0, 0]), c)) > -1e-9, 'outward');
  mirrorObjects(d, [a], { axis: 'y', space: 'world', pivot: 'world' });
  nearv(worldPosition(d, a), [1, 2, 0]);
  assert.ok(m4Det(worldMatrix(d, a)) > 0);
  nearv(objectBasis(d, a)[0], [Math.cos(0.3), Math.sin(0.3), 0]);
});
