// The flight's models and the card's frame (docs/engine/models-card.md): what the processor still draws of the stations, ships and rocks with the GPU renderer on.
//   1. A plan with nothing on the picture (every model the card would draw off it or behind the eye) hands back its leftovers (env.left), and the renderer draws only
//      those (leftOnly): the processor no longer walks every model's polygons to find each off the picture.
//   2. A black hole's lens bending one model keeps only that one on the processor: the line in render.js, and the old way only behind SpaceRenderer.oldFallbacks.
//   3. tools/models-card-lib.mjs: the frame numbers and the pictures' difference.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planScene, ModelStore } from '../src/flight/gpu-models.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { v3 } from '../src/flight/world3d.js';
import { shipModel } from '../src/render/hull3d.js';
import { stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, canisterMesh, markerMesh, shipTypeMesh, settlerMesh } from '../src/flight/models.js';
import { CLASSES } from '../src/flight/traffic.js';
import { statsOf, meanOf, diffPictures } from '../tools/models-card-lib.mjs';

const M = { shipModel, stationMesh, skiffMesh, beetleMesh, npcMesh, baseMesh, canisterMesh, markerMesh, shipTypeMesh, settlerMesh };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
// (the eye 3 AU out on x, looking down -x; a ship a fixed distance along its sight (km): + ahead, - behind)
const cam = { p: [3e8, 0, 0], f: [-1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] };
const ship = (id, along, side = 0) => ({ id, mesh: 'npc', cls: CLASSES[0], p: v3.add(cam.p, v3.add(v3.mul(cam.f, along), v3.mul(cam.r, side))), f: cam.r, r: v3.mul(cam.f, -1), u: cam.u, thrust: 0.4 });
const sceneOf = (models) => ({ o: { cam, t: 10, scene: { bodies: [], stations: [], station: null, byId: {} }, models }, models });
const plan = (models, left) => {
  const r = new SpaceRenderer(); r.use(1);
  const { o } = sceneOf(models);
  return planScene(new ModelStore(), o, { view: { W: r.R.w, H: r.R.h, FOCAL: r.R.focal }, AF: null, stations: [], models, M, rockShapes: SpaceRenderer.shapes(), left });
};

test('a plan with nothing on the picture: null, and its leftovers handed back in env.left', () => {
  const behind = ship('behind', -0.6), far = ship('far', 80); // (0.6 km behind the eye: the card's, off the picture; 80 km ahead: a point of light, the processor's)
  const left = {};
  assert.equal(plan([behind, far], left), null);
  assert.deepEqual(left.cpu.map((m) => m.id), ['far'], 'only the point of light is the processor\'s');
  assert.deepEqual(left.on.map((m) => m.id), ['behind'], 'the ship behind the eye was the card\'s (its flash and light handled as a drawn plan\'s)');
  assert.deepEqual(left.cpuStations, []);
  assert.equal(left.nRocks, 0);
  // (without env.left a null plan is as it was: the callers that only test for null are unchanged)
  assert.equal(plan([behind, far]), null);
  // (a ship in the picture: a plan, the same leftovers in it, env.left untouched)
  const left2 = {}, p = plan([ship('ahead', 0.5), far], left2);
  assert.ok(p && p.n === 1, 'the ship ahead is an instance');
  assert.deepEqual(p.cpu.map((m) => m.id), ['far']);
  assert.deepEqual(left2, {});
});

test('the renderer with an empty plan draws only the leftovers, never every model on the processor', () => {
  const R = new GraphicsRenderer(), drawn = [], stations = [];
  R.flashes = []; R.leftovers = {}; R.rocksDone = false; R.stats = {};
  R.model = (m) => drawn.push(m.id);
  R.station = (o, st) => stations.push(st.id);
  R.inBlend = (f) => f(); R.faunaLight = () => {};
  const left = { cpu: [{ id: 'far' }], cpuStations: [{ id: 'speck' }], on: [{ id: 'behind', p: [0, 0, 0], flash: 0.5 }, { id: 'beast', mesh: 'fauna', p: [1, 0, 0] }], nRocks: 3 };
  assert.equal(R.leftOnly({}, left), true);
  assert.deepEqual(drawn, ['far']);
  assert.deepEqual(stations, ['speck']);
  assert.equal(R.flashes.length, 1, 'a flash of a ship off the picture still lights the frame, as a drawn plan\'s');
  assert.equal(R.leftovers.fauna, 1);
  assert.equal(R.rocksDone, true, 'the rocks\' shapes off the picture: rocks() draws only the specks');
  assert.deepEqual(R.stats.gpuLeft, { models: 1, stations: 1, culled: 2 });
});

test('sceneOnCard hands an empty plan to leftOnly, and the old fallback is only behind SpaceRenderer.oldFallbacks', () => {
  const post = read('src/flight/render-post.js'), rend = read('src/flight/render.js');
  assert.match(post, /const left = SpaceRenderer\.oldFallbacks \? null : \{\};/);
  assert.match(post, /if \(!plan\) return left && left\.cpu \? this\.leftOnly\(o, left\) : false;/);
  assert.match(post, /rockShapes: SpaceRenderer\.shapes\(\), [^\n]*, left(, radii)? \}\);/, 'the plan is asked for its leftovers'); // (edited at the TAA merge: the plan's options now end with TAA's radii after left)
  // (a black hole's lens: the bent models drawn before it on the processor, the rest the card's)
  assert.match(rend, /if \(\(bent\.length && SpaceRenderer\.oldFallbacks\) \|\| !this\.sceneOnCard\(o, stations, rest\)\) \{/);
  assert.doesNotMatch(rend, /if \(bent\.length \|\| !this\.sceneOnCard/);
  assert.equal(SpaceRenderer.oldFallbacks, false, 'the game draws the new way');
});

test('models-card-lib: the frame numbers and the pictures\' difference', () => {
  const s = statsOf([1, 2, 3, 4, 20, NaN]);
  assert.deepEqual(s, { n: 5, median: 3, p90: 20, p99: 20, worst: 20, mean: 6, over16: 1 });
  assert.equal(statsOf([]).n, 0);
  assert.equal(meanOf([1, 2, 4]), 2.33);
  const pic = (f) => { const data = new Uint8Array(4 * 3 * 4); for (let i = 0; i < 12; i++) { data[i * 4] = f(i); data[i * 4 + 3] = 255; } return { w: 4, h: 3, data }; };
  assert.deepEqual(diffPictures(pic(() => 10), pic(() => 10)), { sameSize: true, pixels: 12, px: 0, over: 0, max: 0, box: null });
  assert.deepEqual(diffPictures(pic(() => 10), pic((i) => (i === 5 ? 40 : i === 2 ? 11 : 10))), { sameSize: true, pixels: 12, px: 2, over: 1, max: 30, box: [1, 1, 1, 1] });
  assert.deepEqual(diffPictures(pic(() => 0), { w: 2, h: 2, data: new Uint8Array(16) }), { sameSize: false });
});
