// The LOD policy of every built model (src/models/hdm.js lodPlan, index.js hdMeshOf, gpu-models.js planScene): the fine LOD holds until a model is a few pixels across (in the
// actual picture's pixels), the next LOD crossfades in over a band by a screen-door dither (no switch at a line), a size that barely moves keeps its plan (hysteresis), and the
// card is handed both meshes with complementary dither shares.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lodPlan, lodSettings, LOD_DEAD } from '../src/models/hdm.js';
import { loadHdModel, hdMeshOf, resetLodMemory, setModelsMode } from '../src/models/index.js';
import { planScene, ModelStore, instAt, IT } from '../src/flight/gpu-models.js';
import * as M from '../src/flight/models.js';
import { MODELS_FS, MODELS_VS } from '../src/flight/gpu-models-glsl.js';

const courser = await loadHdModel('courser'), tower = await loadHdModel('control-tower');
test.beforeEach(() => { setModelsMode('hd'); resetLodMemory(); Object.assign(lodSettings, { band: 0.25, scale: 1 }); });
test.after(() => setModelsMode(null));

test('the fine LODs hold to a few pixels: the Courser\'s LOD 0 until about 24 px, LOD 1 until about 9 px (the old policy switched at 90 and 26)', () => {
  assert.deepEqual(courser.lodPx, [24, 9, 0]);
  assert.equal(lodPlan(courser, 60).lod, 0); assert.equal(lodPlan(courser, 31).lod, 0); assert.equal(lodPlan(courser, 31).other, undefined);
  assert.equal(lodPlan(courser, 15).lod, 1); assert.equal(lodPlan(courser, 12).lod, 1); assert.equal(lodPlan(courser, 5).lod, 2);
  assert.deepEqual(tower.lodPx, [28, 9, 0], 'the tower has the same policy');
});

test('a crossfade over a band round each size: the finer LOD\'s share falls smoothly from 1 to 0 across it, never jumping', () => {
  let last = 1, any = false;
  for (let px = 40; px > 3; px -= 0.05) {
    const p = lodPlan(courser, px), share = p.other === undefined ? (p.lod === 0 ? 1 : p.lod === 1 ? 1 : 1) : p.t;
    if (p.other !== undefined) { any = true; assert.ok(p.t >= 0 && p.t <= 1); }
    // the weight of LOD 0 over the sizes: 1 above the band, t in it, 0 below; continuous
    const w0 = p.lod === 0 ? (p.other === undefined ? 1 : p.t) : 0;
    assert.ok(Math.abs(w0 - last) < 0.06, `no jump at ${px.toFixed(2)} px (${last} -> ${w0})`);
    last = w0;
    void share;
  }
  assert.ok(any);
  // both ends of the first band: the whole fine LOD above 30 px, the whole coarse one below 18
  assert.equal(lodPlan(courser, 30.5).other, undefined); assert.equal(lodPlan(courser, 17.9).lod, 1);
});

test('hysteresis: a size that moves by less than the dead zone keeps the plan it had', () => {
  const a = lodPlan(courser, 24), b = lodPlan(courser, 24 * (1 + LOD_DEAD * 0.9), a.px), c = lodPlan(courser, 24 * (1 + LOD_DEAD * 3), a.px);
  assert.equal(b.px, a.px); assert.equal(b.t, a.t); assert.notEqual(c.px, a.px);
  // through the model path: a model asked for twice at nearly one distance gets the same blend
  const v = (dm) => ({ dm, focal: 230 }), m = { id: 'h', mesh: 'courser' };
  const r1 = hdMeshOf(m, v(270)), r2 = hdMeshOf(m, v(271)), r3 = hdMeshOf(m, v(300));
  assert.equal(r1.blend.t, r2.blend.t); assert.notEqual(r3.blend && r3.blend.t, r1.blend.t);
});

test('in a band, hdMeshOf hands over both meshes (the fine one and its blend); outside it, one', () => {
  const m = { id: 'k', mesh: 'courser' };
  const near = hdMeshOf(m, { dm: 100, focal: 230 }), mid = hdMeshOf(m, { dm: 300, focal: 230 }), far = hdMeshOf(m, { dm: 1200, focal: 230 });
  assert.equal(near.hd, 0); assert.equal(near.blend, undefined);
  assert.equal(mid.hd, 0); assert.equal(mid.blend.hd, 1); assert.ok(mid.blend.t > 0 && mid.blend.t < 1); assert.notEqual(mid.src, mid.blend.src);
  assert.equal(far.hd, 2); assert.equal(far.blend, undefined);
  // the tower (the base mesh) has it too
  const b = hdMeshOf({ mesh: 'base', id: 'b' }, { dm: 92 * 230 / 22, focal: 230 }, M);
  assert.equal(b.hd, 0); assert.equal(b.blend.hd, 1);
  // a hard switch (band 0) is one mesh at every size, for the measure of the old behavior
  lodSettings.band = 0;
  assert.equal(hdMeshOf({ id: 'q', mesh: 'courser' }, { dm: 300, focal: 230 }).blend, undefined);
});

test('the render scale changes the size in pixels, so the plan follows the picture actually drawn', () => {
  const at = (focal) => hdMeshOf({ id: 'r' + focal, mesh: 'courser' }, { dm: 450, focal, w: 320 * focal / 230 }).hd;
  assert.equal(at(230), 1); assert.equal(at(230 * 3), 0, 'at render scale 3 the same distance is three times the pixels: the fine LOD still');
});

test('planScene draws both LODs of a model in a band, their dither shares complementary (+t and -t), and one in the clear', () => {
  const store = new ModelStore(), cam = { p: [0, 0, 0], f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] };
  const run = (dm) => planScene(store, { cam, t: 0, scene: {} }, { view: { W: 320, H: 180, FOCAL: 230 }, models: [{ id: 'x', mesh: 'courser', p: [0, dm / 1000, 0], f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1], thrust: 0 }], M, AF: null, stations: [] });
  const dith = (plan, i) => { const per = Math.floor(1024 / IT); return plan.inst[(Math.floor(i / per) * 1024 + (i % per) * IT) * 4 + 9 * 4 + 3]; };
  const clear = run(100), band = run(300);
  assert.equal(clear.n, 1); assert.equal(dith(clear, 0), 0);
  assert.equal(band.n, 2); assert.equal(band.draws.length, 2);
  const a = dith(band, 0), b = dith(band, 1);
  assert.ok(a > 0 && a < 1 && Math.abs(a + b) < 1e-6, `${a} ${b}`);
  assert.deepEqual(band.on.length, 1, 'one model for the frame\'s books');
});

test('the shaders carry the screen door (a 4 x 4 Bayer threshold, the instance record\'s i9.w) and the smooth normals', () => {
  assert.ok(/bayer4/.test(MODELS_FS) && /vDith/.test(MODELS_FS) && /discard/.test(MODELS_FS));
  assert.ok(/vDith = i9\.w/.test(MODELS_VS) && /F_SMOOTH/.test(MODELS_VS) && /octDecode/.test(MODELS_VS));
  assert.ok(/dFdx\(vUV\)/.test(MODELS_FS), 'the mip level by the pixel\'s footprint');
});
