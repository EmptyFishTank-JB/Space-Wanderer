// The loader (src/models/hdm.js, index.js): a model decoded from its manifest and bytes, its polygons in the models pass's own format
// (the polygons models.js makes by hand), the registry's load and its cache, and what it refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeModel, polysOf, bytesOfBase64, lodFor, attachOf } from '../src/models/hdm.js';
import { loadHdModel, hdModel, hdPolys, setModelsMode, HD_MODULES } from '../src/models/index.js';
import { MANIFEST, BIN } from '../src/models/hd/courser.js';

test.beforeEach(() => setModelsMode('hd'));
test.after(() => setModelsMode(null));

test('base64 to bytes, and a model decoded from the module', () => {
  assert.deepEqual([...bytesOfBase64('AQID')], [1, 2, 3]);
  const m = decodeModel(MANIFEST, bytesOfBase64(BIN));
  assert.equal(m.id, 'courser'); assert.equal(m.lods.length, 3);
  assert.equal(m.lods[0].tris, MANIFEST.lods[0].tris); assert.equal(m.lods[0].atlas.w, 1024); // (the racer-level Courser's atlas)
  assert.ok(m.lods[0].pos instanceof Float32Array && m.lods[0].idx instanceof Uint16Array && m.lods[0].atlas.data instanceof Uint32Array);
});

test('a manifest that is not an hd-model, or another schema, is refused', () => {
  assert.throws(() => decodeModel({ assetType: 'vehicle', schema: 1 }, new Uint8Array(4)), /hd-model/);
  assert.throws(() => decodeModel({ ...MANIFEST, schema: 2 }, bytesOfBase64(BIN)), /schema 1/);
  assert.throws(() => decodeModel(null, new Uint8Array(4)));
});

test('polygons: the models pass\'s fields, unit outward normals, one shared atlas, texels, gear and lamp tags', () => {
  const m = decodeModel(MANIFEST, bytesOfBase64(BIN)), P = polysOf(m, 0);
  assert.ok(P.length > 5000 && P.length <= m.lods[0].tris);
  const tex = new Set();
  let gear = 0, tagged = new Set();
  for (const f of P) {
    assert.equal(f.pts.length, 3); assert.ok(Math.abs(Math.hypot(...f.n) - 1) < 1e-6);
    assert.ok(['ext', 'glass', 'lamp'].includes(f.kind)); assert.equal(f.c.length, 3);
    assert.ok(f.c.every((x) => Number.isInteger(x) && x >= 0 && x <= 255));
    if (f.tex) { tex.add(f.tex); assert.equal(f.kind, 'ext'); assert.equal(f.uv.length, 3); assert.equal(f.tex.w, 1024) /* (the racer-level Courser's atlas) */; assert.equal(f.tex.wrap, false); }
    if (f.gear) gear++;
    if (f.tag) tagged.add(f.tag);
  }
  assert.equal(tex.size, 1, 'one atlas for the whole mesh: one texture in the models pass\'s atlas');
  assert.ok(gear > 100, `${gear} gear polygons (they stow with the gear up)`);
  for (const t of ['nav', 'thrust', 'beacon']) assert.ok(tagged.has(t), `lamp tag ${t}`);
});

test('scale and keep(part)', () => {
  const m = decodeModel(MANIFEST, bytesOfBase64(BIN)), a = polysOf(m, 1), b = polysOf(m, 1, { scale: 0.5 }), c = polysOf(m, 1, { keep: (p) => !p.gear });
  assert.equal(a.length, b.length); assert.ok(Math.abs(b[10].pts[0][0] * 2 - a[10].pts[0][0]) < 1e-9);
  assert.ok(c.length < a.length && c.every((f) => !f.gear));
});

test('the registry loads a module once, answers null until it has, and keeps one polygon array a LOD', async () => {
  assert.ok(HD_MODULES.courser && HD_MODULES['control-tower']);
  const p = loadHdModel('courser');
  assert.equal(loadHdModel('courser'), p, 'one load');
  const model = await p;
  assert.equal(hdModel('courser'), model);
  assert.equal(hdPolys('courser', 0), hdPolys('courser', 0), 'the same array: the models pass keeps its baked mesh');
  assert.notEqual(hdPolys('courser', 0), hdPolys('courser', 1));
  assert.equal(await loadHdModel('no-such-model'), null);
  assert.equal(hdModel('no-such-model'), null);
});

test('attach points by kind and id', async () => {
  const m = await loadHdModel('courser');
  assert.deepEqual(attachOf(m, 'seat').p, [9.4, 0, 1.25]);
  assert.equal(attachOf(m, 'hardpoints', 'hp_m_p').size, 'medium');
  assert.equal(attachOf(m, 'nothing'), null);
});

test('lodFor: the first LOD whose size the model reaches', async () => {
  const m = await loadHdModel('courser');
  assert.deepEqual(m.lodPx, [24, 9, 0]); // (the fine LOD stays until the ship is a few pixels long)
  assert.equal(lodFor(m, 500), 0); assert.equal(lodFor(m, 24), 0); assert.equal(lodFor(m, 23), 1); assert.equal(lodFor(m, 9), 1); assert.equal(lodFor(m, 8), 2); assert.equal(lodFor(m, 0), 2); // (the sizes of the first policy were 90 and 26)
});
