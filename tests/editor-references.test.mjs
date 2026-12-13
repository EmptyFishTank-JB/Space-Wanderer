// The editor's reference images (src/editor/references.js): the data model (one picture per flat view, in the view's
// plane in meters), the set-scale helper, the math between the picture and the view, and their keeping: saved with the
// design, loaded back checked, undone with the history, and never part of Export for the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/editor/references.js';
import * as D from '../src/editor/design.js';
import * as H from '../src/editor/history.js';
import { saveDesign, loadDesign, exportProposal } from '../src/editor/io.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const concept = { kind: 'path', path: 'assets/concepts/ships/large-human-industrial-freighter-001.webp', name: 'large-human-industrial-freighter-001' }; // (the concepts moved from docs/concepts to assets/concepts)
const withBox = () => { const d = D.createDesign({ name: 'Ref test' }); D.addPrimitive(d, 'box', {}); return d; };

test('a reference starts whole and refuses a bad source', () => {
  const r = R.makeReference(concept, 0.5, { width: 20, x: 1, y: 2 });
  assert.deepEqual([r.x, r.y, r.width, r.aspect, r.rotation, r.flip, r.visible, r.locked, r.front], [1, 2, 20, 0.5, 0, false, true, false, false]);
  assert.ok(r.opacity > 0 && r.opacity < 1);
  assert.throws(() => R.makeReference({ kind: 'data', url: 'http://x/y.png' }, 1), /data: URL/);
  assert.throws(() => R.makeReference({ kind: 'path', path: '../secret.png' }, 1), /repository/);
  assert.throws(() => R.makeReference({ kind: 'path', path: 'https://x/y.png' }, 1), /repository/);
  assert.throws(() => R.makeReference(concept, 0), /no size/);
  assert.throws(() => R.makeReference(null, 1), /source/);
});

test('the picture and the view\'s plane map into each other, through flip, turn and offset', () => {
  const r = R.makeReference({ kind: 'data', url: PNG, name: 'p' }, 0.5, { width: 10, x: 3, y: -2 });
  // the picture's middle is its center; its left edge 5 m left of it, its top 2.5 m above
  let [u, v] = R.pictureToView(r, 0.5, 0.5); near(u, 3); near(v, -2);
  [u, v] = R.pictureToView(r, 0, 0); near(u, -2); near(v, 0.5);
  r.flip = true; r.rotation = 90;
  for (const [nx, ny] of [[0, 0], [1, 0], [0.3, 0.8], [0.5, 0.5]]) {
    const [pu, pv] = R.pictureToView(r, nx, ny), [bx, by] = R.viewToPicture(r, pu, pv);
    near(bx, nx); near(by, ny);
  }
  // flipped, the picture's left edge is on the right; turned a quarter, that right edge points up
  r.rotation = 0; [u, v] = R.pictureToView(r, 0, 0.5); near(u, 8); near(v, -2);
  r.flip = false; r.rotation = 90; [u, v] = R.pictureToView(r, 1, 0.5); near(u, 3); near(v, 3);
  assert.equal(R.covers(r, 3, -2), true);
  assert.equal(R.covers(r, 30, 30), false);
  assert.equal(R.corners(r).length, 4);
});

test('set scale: two picture points a real distance apart size the picture, their middle staying put', () => {
  const r = R.makeReference({ kind: 'data', url: PNG, name: 'p' }, 0.5, { width: 10, x: 1, y: 1 });
  const a = [0.1, 0.5], b = [0.9, 0.5]; // 8 m apart at 10 m wide
  const mid0 = R.pictureToView(r, 0.5, 0.5), before = [R.pictureToView(r, ...a), R.pictureToView(r, ...b)];
  near(Math.hypot(before[0][0] - before[1][0], before[0][1] - before[1][1]), 8);
  const f = R.setScaleFromPoints(r, a, b, 40);
  near(f, 5); near(r.width, 50);
  const after = [R.pictureToView(r, ...a), R.pictureToView(r, ...b)];
  near(Math.hypot(after[0][0] - after[1][0], after[0][1] - after[1][1]), 40, 1e-7);
  // the points' midpoint is where it was
  near((after[0][0] + after[1][0]) / 2, (before[0][0] + before[1][0]) / 2, 1e-7);
  near((after[0][1] + after[1][1]) / 2, (before[0][1] + before[1][1]) / 2, 1e-7);
  void mid0;
  // also right when the picture is turned and flipped, and for points that aren't level
  r.rotation = 33; r.flip = true;
  R.setScaleFromPoints(r, [0.2, 0.3], [0.7, 0.9], 12);
  const p = R.pictureToView(r, 0.2, 0.3), q = R.pictureToView(r, 0.7, 0.9);
  near(Math.hypot(p[0] - q[0], p[1] - q[1]), 12, 1e-7);
  assert.throws(() => R.setScaleFromPoints(r, [0.1, 0.1], [0.1, 0.1], 5), /same/);
  assert.throws(() => R.setScaleFromPoints(r, [0, 0], [1, 1], 0), /zero/);
  assert.throws(() => R.setScaleFromPoints(r, [0, 0], [1, 1], NaN), /zero/);
});

test('updating a reference keeps every field in range', () => {
  const r = R.makeReference(concept, 0.5);
  R.updateReference(r, { opacity: 3, x: 4, width: -1, rotation: NaN, flip: 1, front: true, bogus: 9 });
  assert.equal(r.opacity, 1); assert.equal(r.x, 4); assert.equal(r.width, 10); assert.equal(r.rotation, 0); assert.equal(r.flip, true); assert.equal(r.front, true);
  assert.equal(r.bogus, undefined);
  R.updateReference(r, { opacity: -2 }); assert.equal(r.opacity, 0);
  // in front, a picture is shown faint whatever its opacity
  r.opacity = 0.9; assert.equal(R.shownOpacity(r), R.FRONT_OPACITY);
  r.front = false; assert.equal(R.shownOpacity(r), 0.9);
});

test('where a picture comes from, and how big a loaded one is kept', () => {
  assert.equal(R.sourceUrl(R.makeReference(concept, 0.5)), '../' + concept.path);
  assert.equal(R.sourceUrl(R.makeReference({ kind: 'data', url: PNG, name: 'p' }, 1)), PNG);
  assert.deepEqual(R.fitSize(1000, 500), [1000, 500]);
  assert.deepEqual(R.fitSize(4096, 2048), [2048, 1024]);
  assert.deepEqual(R.fitSize(1000, 8000), [256, 2048]);
});

test('saved with the design, restored on open (data and concept pictures), and the same text again', () => {
  const d = withBox();
  d.references = { side: R.makeReference(concept, 0.4, { width: 31.5, x: 2, y: 1 }), top: R.makeReference({ kind: 'data', url: PNG, name: 'plan.png' }, 1) };
  R.updateReference(d.references.side, { opacity: 0.25, flip: true, rotation: 3.5, locked: true, front: true, visible: false });
  const text = saveDesign(d), r = loadDesign(text);
  assert.ok(r.ok, r.reason);
  assert.deepEqual(r.design.references, d.references);
  assert.equal(r.design.references.top.src.url, PNG);
  assert.equal(saveDesign(r.design), text);
  assert.deepEqual(r.warnings, []);
});

test('a design without references loads and saves as it did (nothing is added)', () => {
  const d = withBox(), r = loadDesign(saveDesign(d));
  assert.ok(r.ok);
  assert.equal('references' in r.design, false);
});

test('broken references are left out with a word, the rest kept', () => {
  const d = withBox();
  d.references = { side: R.makeReference(concept, 0.4), front: { src: { kind: 'data', url: 'javascript:alert(1)' } }, persp: R.makeReference(concept, 1), top: { opacity: 1 } };
  const r = loadDesign(saveDesign(d));
  assert.ok(r.ok);
  assert.deepEqual(Object.keys(r.design.references), ['side']);
  assert.equal(r.warnings.length, 3);
  // a path that climbs out of the repository, or names another site, is not kept
  const e = withBox();
  e.references = { side: { src: { kind: 'path', path: '../../etc/passwd' }, aspect: 1 }, top: { src: { kind: 'path', path: 'https://x.test/a.png' }, aspect: 1 } };
  assert.deepEqual(loadDesign(saveDesign(e)).design.references, {});
  // missing fields filled, numbers kept in range
  const f = withBox();
  f.references = { front: { src: { kind: 'path', path: 'assets/concepts/ships/a.webp' }, aspect: -1, width: -4, opacity: 7 } }; // (the concepts moved to assets/concepts)
  const c = loadDesign(saveDesign(f)).design.references.front;
  assert.deepEqual([c.width, c.opacity, c.visible, c.locked, c.flip, c.front, c.aspect > 0], [10, 1, true, false, false, false, true]);
  assert.equal(loadDesign(JSON.stringify({ ...JSON.parse(saveDesign(withBox())), references: [1, 2] })).warnings.length, 1);
});

test('adding, changing and removing a reference are undoable steps of the design\'s history', () => {
  const d = withBox(), h = H.createHistory(d);
  H.commit(h, 'Add reference image', () => { d.references = { side: R.makeReference(concept, 0.4) }; });
  H.commit(h, 'Fade', () => { R.updateReference(d.references.side, { opacity: 0.2 }); });
  assert.equal(d.references.side.opacity, 0.2);
  H.undo(h); assert.equal(d.references.side.opacity, 0.6);
  H.undo(h); assert.equal('references' in d, false);
  H.redo(h); assert.equal(d.references.side.src.path, concept.path);
});

test('Export for the game never carries a reference (nor its picture)', () => {
  const d = withBox(), plain = exportProposal(d);
  d.references = { side: R.makeReference({ kind: 'data', url: PNG + 'A'.repeat(500), name: 'secret-plan.png' }, 0.5), top: R.makeReference(concept, 0.4) };
  const out = exportProposal(d), text = JSON.stringify(out);
  assert.equal(text.includes('secret-plan'), false);
  assert.equal(text.includes('data:image'), false);
  assert.equal(text.includes('concepts/ships'), false);
  assert.equal(text.includes('reference'), false);
  assert.deepEqual(out.geometry, plain.geometry);
  assert.deepEqual(out.materials, plain.materials);
  assert.deepEqual(Object.keys(out.files).sort(), Object.keys(plain.files).sort());
});
