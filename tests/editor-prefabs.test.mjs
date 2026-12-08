// The editor's prefabs (src/editor/prefabs.js): made from objects, placed as instances that follow every edit of
// the prefab, unlinked into their own copies, held inside other prefabs without loops, and carried between designs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/editor/design.js';
import * as P from '../src/editor/prefabs.js';
import { worldFaces, parts } from '../src/editor/scene.js';
import { addSnap, joinSnaps, joinGaps, snapsOf } from '../src/editor/snaps.js';
import { moveObjects } from '../src/editor/transform.js';
import { addFinish, newFinish } from '../src/editor/textures.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearv = (a, b, tol = 1e-9) => a.forEach((v, i) => near(v, b[i], tol));
const shape = (d, opts) => worldFaces(d, opts).map((f) => f.points.map((p) => p.map((v) => +v.toFixed(9))));

function pod(d) {
  const body = D.addPrimitive(d, 'cylinder', { radius: 0.5, height: 2, sides: 8 }, { mass: 400, transform: { position: [3, 1, 0] } });
  const fin = D.addPrimitive(d, 'wedge', { size: [0.6, 0.1, 0.5] }, { mass: 20, transform: { position: [3, 1, 1.25] } });
  return [body, fin];
}

test('a prefab made from objects: they go into it, an instance stands where they were, the same shape', () => {
  const d = D.createDesign(), [body, fin] = pod(d), before = shape(d);
  const r = P.makePrefab(d, [body, fin], { name: 'Pod' });
  assert.ok(r.ok);
  assert.equal(d.objects.length, 1);
  const inst = D.getObject(d, r.instance), p = d.prefabs[0];
  assert.equal(inst.prefab, r.prefab);
  assert.equal(p.objects.length, 2);
  nearv(inst.transform.position, [3, 1, 0.25], 1e-12); // the middle of their bounds
  assert.deepEqual(shape(d), before);
  assert.equal(D.massOf(d, r.instance), 420);
  assert.deepEqual(P.listPrefabs(d), [{ id: r.prefab, name: 'Pod', objects: 2, instances: 1, holds: [] }]);
  assert.deepEqual(P.makePrefab(d, []).ok, false);
});

test('every instance follows an edit of its prefab; an unlinked one keeps its own copy', () => {
  const d = D.createDesign(), r = P.makePrefab(d, pod(d), { name: 'Pod' });
  const second = P.placeInstance(d, r.prefab, { position: [0, -6, 0] });
  assert.ok(second.ok);
  assert.equal(P.instancesOf(d, r.prefab).length, 2);
  assert.equal(parts(d).length, 4);
  // edit the prefab: move its fin up 1 m in the prefab's own frame
  const fin = d.prefabs[0].objects[1].id;
  moveObjects(d, [fin], [0, 0, 1], { scope: r.prefab });
  const tops = parts(d).filter((p) => p.id === fin).map((p) => p.matrix[14]);
  assert.deepEqual(tops.map((z) => +z.toFixed(9)), [2.25, 2]);
  // unlinked: a group with copies, no longer following
  const u = P.unlinkInstance(d, second.id);
  assert.ok(u.ok);
  assert.equal(D.getObject(d, second.id).prefab, null);
  assert.equal(u.objects.length, 2);
  assert.ok(u.objects.every((id) => !d.prefabs[0].objects.some((o) => o.id === id)), 'new ids');
  moveObjects(d, [fin], [0, 0, 1], { scope: r.prefab });
  const after = parts(d).map((p) => +p.matrix[14].toFixed(9));
  assert.ok(after.includes(3.25) && after.includes(2), 'the linked one moved, the unlinked one did not');
  assert.equal(P.unlinkInstance(d, second.id).ok, false);
});

test('prefabs inside prefabs, opened all the way down; a loop refused however deep', () => {
  const d = D.createDesign(), a = P.makePrefab(d, pod(d), { name: 'Pod' });
  // a rack of two pods, made into a prefab of its own
  const i2 = P.placeInstance(d, a.prefab, { position: [0, 4, 0] }).id;
  const rack = P.makePrefab(d, [a.instance, i2], { name: 'Rack' });
  assert.equal(d.objects.length, 1);
  assert.deepEqual(P.listPrefabs(d).find((p) => p.id === rack.prefab).holds, [a.prefab]);
  const r2 = P.placeInstance(d, rack.prefab, { position: [0, 0, 10] }).id;
  assert.equal(parts(d).length, 8);
  assert.ok(parts(d).some((p) => p.path.split('/').length === 3), 'a pod inside a rack inside the design');
  assert.equal(D.massOf(d, r2), 840);
  // the pod can't hold the rack (which holds the pod), nor itself
  assert.match(P.placeInstance(d, rack.prefab, { scope: a.prefab }).reason, /can't go inside/);
  assert.equal(P.placeInstance(d, a.prefab, { scope: a.prefab }).ok, false);
  assert.ok(P.prefabContains(d, rack.prefab, a.prefab));
  assert.ok(!P.prefabContains(d, a.prefab, rack.prefab));
  // deep unlink: everything its own
  const u = P.unlinkInstance(d, r2, { deep: true });
  assert.ok(u.ok);
  assert.ok(D.descendantsOf(d, r2).every((id) => !D.getObject(d, id).prefab));
  assert.equal(parts(d).length, 8);
});

test('joins: those inside go into the prefab, those to the rest stay on the instance through its inner points', () => {
  const d = D.createDesign(), [body, fin] = pod(d);
  const hull = D.addPrimitive(d, 'box', { size: [4, 4, 1] }, { transform: { position: [0, 0, -3] } });
  const sb = addSnap(d, body, { position: [0, 0, -1], direction: [0, 0, -1], up: [1, 0, 0] });
  const sf = addSnap(d, fin, { position: [0, 0, -0.25], direction: [0, 0, -1], up: [1, 0, 0] }), sf2 = addSnap(d, body, { position: [0, 0, 1], direction: [0, 0, 1], up: [1, 0, 0] });
  const sh = addSnap(d, hull, { position: [0, 0, 0.5], direction: [0, 0, 1], up: [1, 0, 0] });
  // (a join moves only the first object: the body onto the hull, then the fin onto the body)
  assert.ok(joinSnaps(d, { object: body, snap: sb }, { object: hull, snap: sh }).ok);
  assert.ok(joinSnaps(d, { object: fin, snap: sf }, { object: body, snap: sf2 }).ok);
  const r = P.makePrefab(d, [body, fin], { name: 'Pod' });
  assert.equal(d.prefabs[0].joins.length, 1);
  assert.equal(d.joins.length, 1);
  assert.deepEqual(d.joins.find((j) => j.b.object === hull).a, { object: r.instance, snap: `${body}:${sb}` });
  assert.ok(snapsOf(d, r.instance).some((s) => s.key === `${body}:${sb}`));
  assert.deepEqual(joinGaps(d).map((g) => +g.gap.toFixed(9)), [0]);
  // unlinked, the join follows the copy
  const u = P.unlinkInstance(d, r.instance);
  const copyOfBody = u.objects[0];
  assert.equal(d.joins.find((j) => j.a.object === r.instance).a.snap, `${copyOfBody}:${sb}`);
  assert.deepEqual(joinGaps(d).map((g) => +g.gap.toFixed(9)), [0, 0]);
});

test('a prefab taken out only when nothing uses it (or its instances unlinked); copied; carried to another design', () => {
  const d = D.createDesign(), r = P.makePrefab(d, pod(d), { name: 'Pod' });
  addFinish(d, 'hull_paint', newFinish({ color: '#335577' }));
  D.setObjectFinish(d, d.prefabs[0].objects[0].id, 'hull_paint', { scope: r.prefab });
  assert.match(P.removePrefab(d, r.prefab).reason, /still placed/);
  const copy = P.duplicatePrefab(d, r.prefab);
  assert.equal(d.prefabs.length, 2);
  assert.equal(d.prefabs[1].name, 'Pod copy');
  assert.ok(d.prefabs[1].objects.every((o) => !d.prefabs[0].objects.some((x) => x.id === o.id)));
  P.renamePrefab(d, copy, 'Pod, long');
  // out to a file and into another design whose own hull_paint differs: brought in renamed
  const text = P.exportPrefabs(d, [r.prefab]);
  const e = D.createDesign();
  addFinish(e, 'hull_paint', newFinish({ color: '#aa0000' }));
  D.addPrimitive(e, 'box');
  const got = P.importPrefabs(e, text);
  assert.ok(got.ok);
  assert.equal(e.prefabs.length, 1);
  assert.deepEqual(got.finishes.renamed, { hull_paint: 'hull_paint_2' });
  assert.equal(e.prefabs[0].objects[0].mesh.faces[0].finish, 'hull_paint_2');
  assert.ok(e.prefabs[0].objects.every((o) => o.id !== e.objects[0].id), 'ids that do not clash');
  assert.ok(P.placeInstance(e, got.prefabs[0]).ok);
  assert.equal(parts(e).length, 3);
  assert.equal(P.importPrefabs(e, '{"nope": 1}').ok, false);
  // unlinked when it's taken out
  assert.ok(P.removePrefab(d, r.prefab, { instances: 'unlink' }).ok);
  assert.equal(d.prefabs.length, 1);
  assert.equal(parts(d).length, 2);
});
