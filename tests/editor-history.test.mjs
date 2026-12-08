// The editor's undo and redo (src/editor/history.js): every kind of edit taken back exactly and done again exactly;
// a refused or failed edit leaves no step; a drag is one step, or put back when it's cancelled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../src/editor/history.js';
import * as D from '../src/editor/design.js';
import * as P from '../src/editor/prefabs.js';
import * as T from '../src/editor/textures.js';
import { moveObjects, rotateObjects, scaleObjects, mirrorObjects } from '../src/editor/transform.js';
import { setPosition, setAngles, nudge, beginDrag, dragTo } from '../src/editor/coords.js';
import { addSnap, joinSnaps } from '../src/editor/snaps.js';
import { addAxis, setAxisPreview } from '../src/editor/axes.js';
import { chamferObject, rebuild } from '../src/editor/ops.js';
import { profiles } from '../src/editor/sweep.js';

test('every kind of edit is undone back to exactly what was there, and redone to exactly what it made', () => {
  const d = D.createDesign(), h = H.createHistory(d);
  const ids = {};
  const edits = [
    ['Add box', (x) => { ids.a = D.addPrimitive(x, 'box', { size: [2, 1, 1] }); }],
    ['Add cylinder', (x) => { ids.b = D.addPrimitive(x, 'cylinder', {}, { transform: { position: [3, 0, 0] } }); }],
    ['Add sweep', (x) => { ids.s = D.addSweep(x, { profile: profiles.rect(0.2, 0.2), path: [[0, 0, 0], [1, 0, 0], [1, 1, 0]] }); }],
    ['Rebuild sweep', (x) => rebuild(x, ids.s, { twist: 45 })],
    ['Move', (x) => moveObjects(x, [ids.a], [1, 2, 3])],
    ['Rotate', (x) => rotateObjects(x, [ids.a, ids.b], { axis: 'y', angle: 15, pivot: 'center' })],
    ['Scale', (x) => scaleObjects(x, [ids.b], [1, 2, 1])],
    ['Mirror', (x) => mirrorObjects(x, [ids.b], { axis: 'x' })],
    ['Type position', (x) => setPosition(x, ids.a, [0.1234, null, 5], { tolerance: 0.01 })],
    ['Type angles', (x) => setAngles(x, ids.a, [0, 45, null], { step: 15 })],
    ['Nudge', (x) => nudge(x, [ids.a], { axis: 'z', step: 0.05 })],
    ['Chamfer', (x) => chamferObject(x, ids.a, { distance: 0.05 })],
    ['Primitive size', (x) => D.setPrimitiveParams(x, ids.b, { sides: 6 })],
    ['Finish', (x) => D.setFaceFinish(x, ids.b, [0], 'teal')],
    ['Solid', (x) => D.setSolid(x, [ids.b], false)],
    ['Mass', (x) => D.setMass(x, ids.a, 250)],
    ['Rename', (x) => D.renameObject(x, ids.a, 'Spine')],
    ['Snap', (x) => { ids.sa = addSnap(x, ids.a, { position: [1, 0, 0] }); ids.sb = addSnap(x, ids.b, { position: [-0.5, 0, 0], direction: [-1, 0, 0] }); }],
    ['Join', (x) => joinSnaps(x, { object: ids.b, snap: ids.sb }, { object: ids.a, snap: ids.sa })],
    ['Axis', (x) => { ids.ax = addAxis(x, ids.b, { min: -30, max: 30 }); }],
    ['Axis preview', (x) => setAxisPreview(x, ids.b, ids.ax, 12)],
    ['Group', (x) => { ids.g = D.groupObjects(x, [ids.a, ids.b]); }],
    ['Duplicate', (x) => { [ids.c] = D.duplicateObjects(x, [ids.g], { offset: [0, 4, 0] }); }],
    ['Reparent', (x) => D.setParent(x, ids.s, ids.g)],
    ['Ungroup', (x) => D.ungroup(x, ids.c)],
    ['Make prefab', (x) => { ids.p = P.makePrefab(x, [ids.g], { name: 'Unit' }); }],
    ['Place', (x) => { ids.i = P.placeInstance(x, ids.p.prefab, { position: [0, 0, 6] }).id; }],
    ['Edit prefab', (x) => moveObjects(x, [x.prefabs[0].objects[0].id], [0, 0, 1], { scope: ids.p.prefab })],
    ['Unlink', (x) => P.unlinkInstance(x, ids.i)],
    ['Remove', (x) => D.removeObjects(x, [ids.i])],
    ['New finish', (x) => { ids.f = T.addFinish(x, 'paint', T.newFinish({ color: '#224466' })); }],
    ['Paint', (x) => T.paintPixel(x.finishes[ids.f], 3, 4, '#ffffff')],
    ['Fill', (x) => T.fill(x.finishes[ids.f], 0, 0, '.', { contiguous: true }) || T.fill(x.finishes[ids.f], 0, 0, T.addPaletteColor(x.finishes[ids.f], '#000000'))],
    ['Recolor', (x) => T.setPaletteColor(x.finishes[ids.f], '.', '#123456')],
    ['Rename finish', (x) => T.renameFinish(x, ids.f, 'hull_paint')],
    ['Import finishes', (x) => T.importLibrary(x, T.exportLibrary(T.createLibrary({ glow: T.newFinish({ emissive: 0.8 }) })))],
    ['Delete finish', (x) => T.deleteFinish(x, 'glow')],
    ['Remove prefab', (x) => P.removePrefab(x, ids.p.prefab, { instances: 'unlink' })],
  ];
  const states = [JSON.stringify(d)];
  for (const [label, fn] of edits) {
    const r = H.commit(h, label, fn);
    assert.notEqual(r && r.ok, false, `${label}: ${r && r.reason}`);
    const now = JSON.stringify(d);
    assert.notEqual(now, states[states.length - 1], `${label} changed something`);
    states.push(now);
    assert.equal(H.undoLabel(h), label);
  }
  assert.equal(h.past.length, edits.length);
  for (let i = edits.length - 1; i >= 0; i--) {
    assert.ok(H.undo(h));
    assert.equal(JSON.stringify(d), states[i], `undo ${edits[i][0]}`);
    assert.equal(H.redoLabel(h), edits[i][0]);
  }
  assert.ok(!H.canUndo(h));
  for (let i = 0; i < edits.length; i++) {
    assert.ok(H.redo(h));
    assert.equal(JSON.stringify(d), states[i + 1], `redo ${edits[i][0]}`);
  }
  assert.ok(!H.canRedo(h));
  // a new edit after an undo drops what could have been redone
  H.undo(h);
  H.commit(h, 'Move', (x) => moveObjects(x, [x.objects[0].id], [0, 0, 1]));
  assert.ok(!H.canRedo(h));
});

test('a refused edit, an edit that throws, or one that changes nothing leaves no step and nothing changed', () => {
  const d = D.createDesign(), h = H.createHistory(d), a = D.addPrimitive(d, 'box');
  H.reset(h);
  const before = JSON.stringify(d);
  const r = H.commit(h, 'Chamfer', (x) => chamferObject(x, a, { edges: [[0, 6]], distance: 0.1 }));
  assert.equal(r.ok, false);
  assert.throws(() => H.commit(h, 'Broken', (x) => { moveObjects(x, [a], [1, 0, 0]); throw new Error('boom'); }), /boom/);
  assert.equal(JSON.stringify(d), before);
  H.commit(h, 'Nothing', () => {});
  assert.equal(h.past.length, 0);
  assert.equal(H.undo(h), false);
});

test('a drag is one step however many moves it made, put back if it is cancelled; the target stays the same object', () => {
  const d = D.createDesign(), h = H.createHistory(d), a = D.addPrimitive(d, 'box');
  H.reset(h);
  const start = JSON.stringify(d), objects = d.objects;
  H.begin(h, 'Drag');
  const drag = beginDrag(d, [a]);
  for (let i = 1; i <= 20; i++) dragTo(d, drag, [i * 0.1, 0, 0], { step: 0.25 });
  assert.equal(H.canUndo(h), false, 'no undo in the middle of a drag');
  assert.ok(H.end(h));
  assert.equal(h.past.length, 1);
  H.undo(h);
  assert.equal(JSON.stringify(d), start);
  H.begin(h, 'Drag');
  dragTo(d, beginDrag(d, [a]), [5, 0, 0]);
  H.cancel(h);
  assert.equal(JSON.stringify(d), start);
  assert.equal(h.past.length, 0);
  assert.notEqual(d.objects, objects, 'fields replaced in place');
  assert.equal(h.target, d);
});

test('steps share what they did not change, and only so many are kept', () => {
  const d = D.createDesign(), h = H.createHistory(d, { limit: 5 });
  const ids = Array.from({ length: 4 }, () => D.addPrimitive(d, 'sphere'));
  H.reset(h);
  for (let i = 0; i < 8; i++) H.commit(h, 'Move', (x) => moveObjects(x, [ids[0]], [1, 0, 0]));
  assert.equal(h.past.length, 5);
  const last = h.past[h.past.length - 1].snap;
  // the spheres not moved: the very same strings in the step and in the present
  assert.equal(last.objects.items[3], h.last.objects.items[3]);
  assert.notEqual(last.objects.items[0], h.last.objects.items[0]);
  // a texture library has a history of its own the same way
  const lib = T.createLibrary(), hl = H.createHistory(lib);
  H.commit(hl, 'Add', (x) => T.addFinish(x, 'one', T.newFinish()));
  H.commit(hl, 'Paint', (x) => T.paintPixel(x.finishes.one, 0, 0, '#ff0000'));
  H.undo(hl);
  assert.equal(lib.finishes.one.tile[0][0], '.');
  H.undo(hl);
  assert.deepEqual(lib.finishes, {});
});
