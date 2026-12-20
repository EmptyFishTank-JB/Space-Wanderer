// LOD choice by screen size in the models pass (gpu-models.js meshOf -> src/models/index.js hdMeshOf): a ship's LOD from its length in pixels, one stable
// mesh a LOD (so the card keeps its baked copy), the settlement's tower swapped into the base mesh by LOD, and the triangle counts the docs quote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { meshOf, ModelStore } from '../src/flight/gpu-models.js';
import * as M from '../src/flight/models.js';
import { loadHdModel, hdMeshOf, hdPolys, setModelsMode, composeBase } from '../src/models/index.js';
import { lodFor } from '../src/models/hdm.js';

await Promise.all([loadHdModel('courser'), loadHdModel('control-tower')]);
test.beforeEach(() => setModelsMode('hd'));
test.after(() => setModelsMode(null));
const FOCAL = 230;
const ship = { id: 's', mesh: 'courser' };

test('a ship\'s LOD follows its length in pixels (28 m at the camera\'s focal length)', () => {
  const at = (dm) => hdMeshOf(ship, { dm, focal: FOCAL }).hd;
  assert.equal(at(30), 0); assert.equal(at(60), 0);                    // 28 * 230 / 60 = 107 px
  // (the fine LODs now hold to a few pixels, in the actual picture's pixels, with a crossfade band round each size: src/models/hdm.js lodPlan)
  assert.equal(at(100), 0); assert.equal(at(200), 0);                  // 64 px .. 32 px
  assert.equal(at(400), 1); assert.equal(at(500), 1);                  // 16 px .. 13 px
  assert.equal(at(1100), 2); assert.equal(at(5000), 2);
  // the render scale changes nothing (focal and width twice: the same angular size, the same LOD, so one scene makes one plan); a zoom (focal twice, same width) keeps the finer LOD twice as far
  assert.equal(hdMeshOf(ship, { dm: 120, focal: FOCAL * 2, w: 640 }).hd, at(120));
  assert.equal(hdMeshOf(ship, { dm: 120, focal: FOCAL * 2, w: 320 }).hd, 0);
});

test('a LOD is one mesh: the same polygons, the same label, a different one for each LOD', () => {
  const a = hdMeshOf(ship, { dm: 40, focal: FOCAL }), b = hdMeshOf(ship, { dm: 45, focal: FOCAL }), c = hdMeshOf(ship, { dm: 450, focal: FOCAL }); // (LOD 1 now starts at 450 m)
  assert.equal(a.src, b.src); assert.equal(a.label, b.label); assert.notEqual(a.src, c.src); assert.notEqual(a.label, c.label);
  assert.equal(a.kind, 'poly'); assert.equal(a.unique, true);
  const store = new ModelStore(), e1 = store.mesh(`${a.label}#${store.uid(a.src)}`, a.src), e2 = store.mesh(`${b.label}#${store.uid(b.src)}`, b.src);
  assert.equal(e1, e2, 'the card bakes it once');
  assert.ok(e1.tris === a.src.length && e1.tris > 5000);
});

test('the triangle counts a LOD, lighter far away', () => {
  const n = [0, 1, 2].map((l) => hdPolys('courser', l).length), t = [0, 1, 2].map((l) => hdPolys('control-tower', l).length);
  assert.ok(n[0] > n[1] && n[1] > n[2] && n[2] > 300, n.join(' '));
  assert.ok(t[0] > t[1] && t[1] > t[2] && t[2] > 100, t.join(' '));
  assert.ok(n[0] / n[2] >= 6 && t[0] / t[2] >= 4);
});

test('an NPC Courser (a visiting ship) draws the same model; other ships are not touched', () => {
  const npc = { id: 'n', mesh: 'npc', cls: { id: 'courser' } };
  assert.equal(hdMeshOf(npc, { dm: 50, focal: FOCAL }).src, hdPolys('courser', 0));
  assert.equal(hdMeshOf({ mesh: 'kestrel' }, { dm: 50, focal: FOCAL }), null);
  assert.equal(hdMeshOf({ mesh: 'npc', cls: { id: 'tern' } }, { dm: 50, focal: FOCAL }), null);
  assert.equal(hdMeshOf(ship, null), null, 'no view: nothing');
});

test('the settlement: the hand-coded tower out, the built one in, the rest as it was; LOD by the tower\'s height in pixels', () => {
  const base = { mesh: 'base' }, classic = M.baseMesh();
  const a = hdMeshOf(base, { dm: 150, focal: FOCAL, }, M), far = hdMeshOf(base, { dm: 5000, focal: FOCAL }, M);
  assert.equal(a.hd, 0); assert.equal(far.hd, 2);
  const tower = hdPolys('control-tower', 0), kept = a.src.length - tower.length;
  assert.ok(kept < classic.length && classic.length - kept >= 20 && classic.length - kept <= 40, `${classic.length - kept} hand-coded tower faces left out`);
  assert.equal(hdMeshOf(base, { dm: 150, focal: FOCAL }, M).src, a.src, 'one array a LOD');
  assert.deepEqual(a.src.slice(0, 3).map((f) => f.pts[0]), classic.slice(0, 3).map((f) => f.pts[0]), 'the apron and the pads first, as before');
  // no tower face remains in the old tower's box except the built one's
  const inBox = (f) => f.pts.every((p) => p[0] > -8 && p[0] < 26 && Math.abs(p[1]) < 17 && p[2] > 0.2);
  assert.equal(composeBase(classic, []).filter(inBox).length, 0);
  assert.equal(lodFor({ lodPx: [110, 28, 0], lods: [1, 2, 3] }, 100), 1);
});

test('meshOf (the card\'s own entry) takes the built model, and the hand-coded one when the view is not given', () => {
  const m = { id: 's', mesh: 'courser', fit: null };
  const hd = meshOf(m, M, { dm: 40, focal: FOCAL }), classic = meshOf(m, M);
  assert.ok(/hd0$/.test(hd.label) && hd.src.length > 5000);
  assert.equal(classic.label, 'courser'); assert.ok(classic.src.length < 400 && classic.src === M.shipTypeMesh('courser'));
});
