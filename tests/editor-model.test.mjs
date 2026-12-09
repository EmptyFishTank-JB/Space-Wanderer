// The editor's model (src/editor/design.js, snaps.js, axes.js, scene.js): a design's objects with ids, names,
// parents and transforms, meshes with a finish per face, solidity and mass; snap points and joins; rotation axes
// with a preview; what the scene shows and what a ray picks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/editor/design.js';
import { addSnap, removeSnap, snapsOf, joinSnaps, joinGaps, joinsOf, unjoin } from '../src/editor/snaps.js';
import { addAxis, updateAxis, setAxisPreview, stepAxis, axisWorld, removeAxis } from '../src/editor/axes.js';
import { parts, worldFaces, pickFace, pickEdge, selectionBounds } from '../src/editor/scene.js';
import { validateFinish } from '../src/editor/textures.js';
import { qAxisAngle, m4Point, dot, DEG } from '../src/editor/vec.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearv = (a, b, tol = 1e-9) => a.forEach((v, i) => near(v, b[i], tol));

test("a new design: versioned, in the ship's frame, empty, with a finish to paint with", () => {
  const d = D.createDesign({ name: 'Cutter Mk 2' });
  assert.equal(d.format, D.DESIGN_FORMAT);
  assert.equal(d.schema, 1);
  assert.equal(d.id, 'cutter_mk_2');
  assert.deepEqual(d.axes, { x: 'east, fore', y: 'north, port', z: 'up' }); // (edited: the design's frame is right-handed now)
  assert.deepEqual([d.objects, d.prefabs, d.joins], [[], [], []]);
  assert.deepEqual(validateFinish(d.finishes.steel), []);
});

test('objects: unique ids and names, a transform, a mesh with a finish per face, solid and a mass', () => {
  const d = D.createDesign();
  const a = D.addPrimitive(d, 'box', { size: [2, 1, 1] }, { finish: 'steel' }), b = D.addPrimitive(d, 'box'), s = D.addSweep(d, { profile: [[0, 0], [1, 0], [0, 1]], path: [[0, 0, 0], [0, 0, 1]] });
  assert.notEqual(a, b);
  assert.deepEqual(d.objects.map((o) => o.name), ['Box 1', 'Box 2', 'Sweep 1']);
  const o = D.getObject(d, a);
  assert.deepEqual(o.transform, { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
  assert.equal(o.solid, true);
  assert.equal(o.mass, 0);
  assert.deepEqual(o.source, { kind: 'box', params: { size: [2, 1, 1] } });
  D.setFaceFinish(d, a, [0, 2], 'teal');
  assert.deepEqual(o.mesh.faces.map((f) => f.finish), ['teal', 'steel', 'teal', 'steel', 'steel', 'steel']);
  assert.equal(D.finishUses(d, 'teal').length, 2);
  assert.equal(D.remapFinish(d, 'teal', 'steel'), 2);
  D.setObjectFinish(d, b, 'orange');
  assert.ok(D.getObject(d, b).mesh.faces.every((f) => f.finish === 'orange'));
  D.setSolid(d, [b], false);
  assert.equal(D.getObject(d, b).solid, false);
  D.setMass(d, a, 1200);
  assert.throws(() => D.setMass(d, a, -1), /zero or more/);
  // made again from new parameters while it's still the primitive it was
  assert.ok(D.setPrimitiveParams(d, a, { size: [4, 1, 1] }).ok);
  assert.equal(D.getObject(d, a).mesh.vertices[1][0], 2);
  D.replaceMesh(d, a, D.getObject(d, b).mesh);
  assert.equal(D.setPrimitiveParams(d, a, { size: [1, 1, 1] }).ok, false);
  assert.ok(D.getObject(d, s).mesh);
  assert.throws(() => D.getObject(d, 'o999'), /no object o999/);
});

test('parents and groups: world matrices through the chain, kept in place when reparented, no loops', () => {
  const d = D.createDesign();
  const a = D.addPrimitive(d, 'box', {}, { transform: { position: [1, 0, 0] } }), b = D.addPrimitive(d, 'box', {}, { transform: { position: [3, 0, 2] } });
  const g = D.groupObjects(d, [a, b], { name: 'Pod' });
  assert.equal(D.getObject(d, g).name, 'Pod');
  nearv(D.worldPosition(d, g), [2, 0, 1]);
  assert.deepEqual(D.childrenOf(d, g), [a, b]);
  nearv(D.worldPosition(d, a), [1, 0, 0]);
  nearv(D.getObject(d, a).transform.position, [-1, 0, -1]);
  D.getObject(d, g).transform.rotation = qAxisAngle([0, 0, 1], 90 * DEG);
  nearv(D.worldPosition(d, a), [2, -1, 0]);
  assert.equal(D.setParent(d, g, a).ok, false, 'a group cannot go inside its own child');
  assert.deepEqual(D.topLevel(d, [a, g]), [g]);
  assert.deepEqual(D.ancestorsOf(d, a), [g]);
  const r = D.ungroup(d, g);
  assert.ok(r.ok);
  nearv(D.worldPosition(d, a), [2, -1, 0]);
  assert.equal(D.getObject(d, a).parent, null);
  assert.ok(!D.hasObject(d, g));
});

test('copies with all inside them and the joins among them; removal takes the inside and the joins too', () => {
  const d = D.createDesign();
  const a = D.addPrimitive(d, 'box'), b = D.addPrimitive(d, 'box', {}, { transform: { position: [2, 0, 0] } });
  const g = D.groupObjects(d, [a, b]);
  const sa = addSnap(d, a, { position: [0.5, 0, 0] }), sb = addSnap(d, b, { position: [-0.5, 0, 0], direction: [-1, 0, 0] });
  assert.ok(joinSnaps(d, { object: a, snap: sa }, { object: b, snap: sb }).ok);
  const [copy] = D.duplicateObjects(d, [g], { offset: [0, 5, 0] });
  assert.equal(D.descendantsOf(d, copy).length, 2);
  assert.equal(d.joins.length, 2);
  nearv(D.worldPosition(d, copy), [D.worldPosition(d, g)[0], 5, 0]);
  assert.ok(D.getObject(d, copy).name !== D.getObject(d, g).name);
  const gone = D.removeObjects(d, [copy]);
  assert.equal(gone.length, 3);
  assert.equal(d.joins.length, 1);
  assert.equal(d.objects.length, 3);
});

test("snap points and joining: the moved object's point meets the other's, facing it, ups together; the join kept", () => {
  const d = D.createDesign();
  const hull = D.addPrimitive(d, 'box', { size: [4, 2, 2] }), pod = D.addPrimitive(d, 'cylinder', { radius: 0.4, height: 1 }, { transform: { position: [9, 9, 9], rotation: qAxisAngle([1, 2, 3], 1) } });
  const sh = addSnap(d, hull, { name: 'Dorsal mount', position: [0, 0, 1], direction: [0, 0, 1], up: [1, 0, 0.3] });
  assert.deepEqual(D.getObject(d, hull).snaps[0].up, [1, 0, 0], 'the up made square to the direction');
  const sp = addSnap(d, pod, { name: 'Foot', position: [0, 0, -0.5], direction: [0, 0, -1], up: [1, 0, 0] });
  const j = joinSnaps(d, { object: pod, snap: sp }, { object: hull, snap: sh });
  assert.ok(j.ok);
  const [A] = snapsOf(d, pod), [B] = snapsOf(d, hull);
  nearv(A.position, B.position);
  near(dot(A.direction, B.direction), -1);
  nearv(A.up, B.up);
  nearv(D.worldPosition(d, pod), [0, 0, 1.5]);
  assert.deepEqual(joinGaps(d).map((g) => +g.gap.toFixed(9)), [0]);
  assert.equal(joinsOf(d, hull).length, 1);
  // a roll about the join turns the up
  joinSnaps(d, { object: pod, snap: sp }, { object: hull, snap: sh }, { roll: 90 });
  nearv(snapsOf(d, pod)[0].up, [0, 1, 0]);
  assert.equal(d.joins.length, 1, 'joined again, not twice');
  // refused: to itself, or to what's inside it
  assert.equal(joinSnaps(d, { object: pod, snap: sp }, { object: pod, snap: sp }).ok, false);
  const kid = D.addPrimitive(d, 'box', {}, { parent: pod }), sk = addSnap(d, kid);
  assert.match(joinSnaps(d, { object: kid, snap: sk }, { object: pod, snap: sp }).reason, /inside the other/);
  // a group offers its children's points by path
  assert.deepEqual(snapsOf(d, pod).map((s) => s.key), [sp, `${kid}:${sk}`]);
  removeSnap(d, hull, sh);
  assert.equal(d.joins.length, 0);
  assert.equal(unjoin(d, 'j999'), false);
});

test('axes: data and a preview angle within limits; the posed part turns about the axis line', () => {
  const d = D.createDesign();
  const t = D.addPrimitive(d, 'box', { size: [1, 0.2, 0.2] }, { transform: { position: [5, 0, 0], scale: [2, 1, 1] } });
  const ax = addAxis(d, t, { name: 'Gimbal', origin: [-0.5, 0, 0], direction: [0, 0, 1], min: -20, max: 20, speed: 30 });
  assert.equal(setAxisPreview(d, t, ax, 45), 20);
  // the far end (x = +0.5 in its own frame, 1 m out once scaled from x = −1) swings round the hinge at 4 m
  const m = D.worldMatrix(d, t, { posed: true }), end = m4Point(m, [0.5, 0, 0]);
  nearv(end, [4 + 2 * Math.cos(20 * DEG), 2 * Math.sin(20 * DEG), 0]);
  nearv(m4Point(m, [-0.5, 0, 0]), [4, 0, 0], 1e-12);
  nearv(m4Point(D.worldMatrix(d, t), [0.5, 0, 0]), [6, 0, 0], 1e-12);
  const w = axisWorld(d, t, ax);
  nearv(w.origin, [4, 0, 0]); nearv(w.direction, [0, 0, 1]);
  // the preview runs to and fro between the limits, round and round without them
  assert.deepEqual(stepAxis({ min: -20, max: 20, speed: 30 }, 10, 1, 1), { angle: 0, dirSign: -1 });
  assert.equal(stepAxis({ min: null, max: null, speed: 90 }, 170, 1).angle, -100);
  updateAxis(d, t, ax, { min: -5, max: 5 });
  assert.equal(D.getObject(d, t).axes[0].preview, 5);
  assert.throws(() => updateAxis(d, t, ax, { min: 10, max: 0 }), /least is over the most/);
  assert.throws(() => addAxis(d, t, { direction: [0, 0, 0] }), /can't be zero/);
  removeAxis(d, t, ax);
  assert.equal(D.getObject(d, t).axes.length, 0);
});

test("mass with all inside; the scene: parts, faces outward, a ray's face and nearest edge, bounds", () => {
  const d = D.createDesign();
  const a = D.addPrimitive(d, 'box', { size: [2, 2, 2] }, { mass: 100 }), b = D.addPrimitive(d, 'box', {}, { mass: 50, transform: { position: [5, 0, 0] } });
  const g = D.groupObjects(d, [a, b]);
  D.setMass(d, g, 10);
  assert.equal(D.massOf(d, g), 160);
  assert.equal(D.totalMass(d), 160);
  assert.equal(parts(d).length, 2);
  assert.equal(worldFaces(d).length, 12);
  const hit = pickFace(d, [-10, 0.2, 0.1], [1, 0, 0]);
  assert.equal(hit.object, a);
  near(hit.distance, 9);
  nearv(hit.normal, [-1, 0, 0]);
  assert.equal(pickFace(d, [-10, 5, 0], [1, 0, 0]), null);
  // the edge nearest a ray passing just off the box's top front edge (along Y at x = 1, z = 1)
  const e = pickEdge(d, a, [1.05, 0.3, 5], [0, 0, -1], { maxDistance: 0.1 });
  const vs = D.getObject(d, a).mesh.vertices;
  assert.ok(e.edge.every((i) => vs[i][0] === 1 && vs[i][2] === 1));
  assert.equal(pickEdge(d, a, [3, 3, 5], [0, 0, -1], { maxDistance: 0.1 }), null);
  const bb = selectionBounds(d, [g]);
  assert.deepEqual(bb, { min: [-1, -1, -1], max: [5.5, 1, 1] });
});
