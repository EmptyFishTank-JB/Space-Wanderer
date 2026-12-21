// The processor-side hot spots of the benchmark's descent, city and 300 km handoff (docs/perf/cpu-hotspots/): the sea spectra, the ground's grids and the world's ball as the card's ocean pass.
// What they all keep is what the game sees: an ocean made in slices is the ocean made whole, a grid's heights do not depend on the path the eye took to it, a grid made ahead is the grid made on
// the frame, and the ground's own ball goes to the card's ocean pass only in the one GPU frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { makeOcean, makeOceanGen } from '../src/flight/sea-fft.js';
import { windSea, oceanOf, warmOcean, warmSea, anchorsAt } from '../src/flight/sea.js';
import { canDrawOcean } from '../src/flight/gpu-ocean.js';
import { systemScene, advance, v3, rotate, relief } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { MW1_SEED } from '../src/space/world.js';
import { prepTick, PREP } from '../src/flight/world-prep.js';

const G = 9.81;
const OW = { ...windSea(11, 2500, G), dir: 0.3 };

test('an ocean made in slices is the ocean made whole, in short slices', () => {
  const whole = makeOcean(OW, 11, G, 4000, 31, 0.03);
  const job = makeOceanGen(OW, 11, G, 4000, 31, 0.03);
  let n = 0, worst = 0, sea;
  for (;;) { const t = performance.now(), r = job.next(); worst = Math.max(worst, performance.now() - t); n++; if (r.done) { sea = r.value; break; } }
  assert.ok(n >= 15, `${n} slices`);
  assert.ok(worst < 60, `longest slice ${worst.toFixed(1)} ms (the whole ocean takes 50 to 90)`);
  assert.deepEqual(sea.foamK, whole.foamK);
  assert.equal(sea.sig2, whole.sig2);
  for (let c = 0; c < 2; c++) {
    assert.deepEqual(Array.from(sea.cascades[c].ar), Array.from(whole.cascades[c].ar));
    assert.deepEqual(Array.from(sea.cascades[c].ai), Array.from(whole.cascades[c].ai));
  }
});

test('warmOcean hands oceanOf a half-made ocean to finish, and it is the same ocean', () => {
  const A = { st: { wind: OW, U: 11, whitecap: 0.03 }, g: G, depth: 4000, seed: 31, ocean: null };
  assert.equal(warmOcean(A, performance.now()), false, 'no time: not done');
  assert.ok(A.oceanJob, 'the job is kept');
  const part = A.oceanJob;
  const O = oceanOf(A);
  assert.equal(A.oceanJob, null); assert.equal(A.ocean, O);
  assert.equal(oceanOf(A), O, 'made once');
  const fresh = makeOcean(OW, 11, G, 4000, 31, 0.03);
  assert.deepEqual(O.foamK, fresh.foamK); assert.deepEqual(Array.from(O.cascades[1].ar), Array.from(fresh.cascades[1].ar));
  assert.ok(part, 'it was a job');
  assert.equal(warmOcean(A, 0), true, 'already made');
});

const sol = () => { const s = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, s.startMt); advance(scene, s.startMt); return scene; };

test('warmSea makes the eye\'s patch and the neighbors it is near, a slice at a time', () => {
  const body = sol().byId.earth, nB = v3.norm([0.3, 0.5, 0.8124]);
  assert.equal(warmSea(body, nB, performance.now()), false, 'no time');
  assert.equal(warmSea(body, nB, Infinity), true);
  for (const { A } of anchorsAt(body, nB, [])) assert.ok(A.ocean, 'the anchors under the eye are made');
});

test('the ground\'s grids do not depend on the path the eye took, and a grid made ahead is the grid made on the frame', async () => {
  const A = await import('../src/flight/ground.js?path-a'), B = await import('../src/flight/ground.js?path-b'), C = await import('../src/flight/ground.js?path-c');
  const body = sol().byId.earth, nb0 = v3.norm([0.3, 0.5, 0.8124]), alt = 0.6;
  // the same place, reached by A with a stop on the way (so it reuses the vertices of the first grids) and by B straight there
  const step = (A.baseCell(alt) / body.R) * 2, near = (k) => v3.norm([nb0[0] + k * step, nb0[1], nb0[2]]);
  A.groundGrids(body, nb0, alt); A.groundGrids(body, near(1), alt);
  const a = A.groundGrids(body, near(3), alt), b = B.groundGrids(body, near(3), alt);
  assert.equal(a.length, b.length);
  for (let k = 0; k < a.length; k++) {
    assert.deepEqual(Array.from(a[k].h), Array.from(b[k].h), `ring ${k} heights`);
    assert.deepEqual(Array.from(a[k].pos), Array.from(b[k].pos), `ring ${k} places`);
  }
  // a grid's heights are the world's relief at its vertices
  const g = a[0], i = 5, j = 9, n = g.n, d = [g.dir[(j * n + i) * 3], g.dir[(j * n + i) * 3 + 1], g.dir[(j * n + i) * 3 + 2]];
  assert.equal(g.h[j * n + i], Math.fround(relief(body, d)));
  // made ahead: slices, then the frame's call finds them
  let calls = 0;
  while (!C.warmGround(body, near(3), alt, performance.now() + 1)) { calls++; assert.ok(calls < 4000, 'it finishes'); }
  assert.ok(calls >= 2, `${calls} slices`);
  const c = C.groundGrids(body, near(3), alt);
  for (let k = 0; k < c.length; k++) assert.deepEqual(Array.from(c[k].h), Array.from(b[k].h), `ring ${k} made ahead`);
});

test('the ground\'s own ball is the ocean pass\'s only in the one GPU frame, and not within a kilometer of the eye', () => {
  const S = { kind: 'disc', b: { R: 6371 }, star: false, meshed: true, ringsOnly: false, ring: null, flow: null, seaS: {}, tex: {}, hgt: 9, detail: true, rad: 6362 }, view = { W: 320, H: 180, FOCAL: 300 };
  assert.equal(canDrawOcean(S, view), false, 'no one GPU frame: the processor\'s');
  assert.equal(canDrawOcean(S, { ...view, meshed: true }), true);
  assert.equal(canDrawOcean({ ...S, hgt: 0.5 }, { ...view, meshed: true }), false, 'a ball a few meters under the eye');
  assert.equal(canDrawOcean({ ...S, seaS: null }, { ...view, meshed: true }), false, 'no seas');
  assert.equal(canDrawOcean({ ...S, ring: { inner: 1, outer: 2 } }, { ...view, meshed: true }), false, 'a ring');
});

test('prepTick reports what is left and warms the seas of the worlds it passes', async () => {
  const scene = sol(), body = scene.byId.earth, camP = v3.add(body.c, v3.mul(v3.norm([0.3, 0.5, 0.8124]), body.R + 340));
  let r = prepTick(scene, camP, 0.016, { budgetMs: 0.1 });
  assert.ok(r.pending > 0, 'a world not made ready has things pending');
  const t0 = performance.now();
  for (let i = 0; i < 4000 && r.pending; i++) { r = prepTick(scene, camP, 0.016, { budgetMs: 4, targetId: body.id }); assert.ok(r.ms < 200, `a tick of ${r.ms.toFixed(0)} ms`); }
  assert.equal((await import('../src/render/celestial.js')).plainTextureJob(scene.byId.luna.b, scene.byId.luna.texSeed), null, 'Luna, at 0.45 degrees across from there, has its map made');
  assert.equal(r.pending, 0, `ready after ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  for (const { A } of anchorsAt(body, v3.norm(rotate(v3.sub(camP, body.c), body.axis, -body.spin)), [])) assert.ok(A.ocean, 'its sea is made');
});

test('a plain world\'s map made in slices is the map made whole, and prepTick makes the ones in view ahead of the frame', async () => {
  const scene = sol(), moon = scene.byId.luna;
  assert.ok(moon && moon.b, 'Luna is in Sol');
  const ref = await import('../src/render/celestial.js?whole'), cel = await import('../src/render/celestial.js?sliced'); // (two modules of their own: their caches are theirs)
  const whole = ref.bodyTexture(moon.b, moon.texSeed);
  const job = cel.plainTextureJob(moon.b, moon.texSeed);
  assert.ok(job, 'a job for a map not yet made');
  let n = 0, worst = 0;
  for (;;) { const t = performance.now(), r = job.next(); worst = Math.max(worst, performance.now() - t); n++; if (r.done) break; }
  assert.ok(n >= 10, `${n} slices`); assert.ok(worst < 40, `longest slice ${worst.toFixed(1)} ms (the whole map is about 50)`);
  assert.equal(cel.plainTextureJob(moon.b, moon.texSeed), null, 'kept now');
  const got = cel.bodyTexture(moon.b, moon.texSeed);
  assert.deepEqual(Array.from(got.data.subarray(0, 4000)), Array.from(whole.data.subarray(0, 4000)));
  assert.equal(Buffer.compare(Buffer.from(got.data.buffer, got.data.byteOffset, got.data.byteLength), Buffer.from(whole.data.buffer, whole.data.byteOffset, whole.data.byteLength)), 0);
});
