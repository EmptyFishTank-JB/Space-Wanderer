// The surface frame's processor cuts (docs/engine/surface-perf.md), each the same picture and the same numbers as before: a world's texture found without building its key each time (a map
// world's sea test asks for it per sample), the close detail's cells that hold nothing never keyed or kept, the cells of a layer worked out ahead of the eye coming down into its reach (a slice
// a frame, the window then the same), and the address's terrain version read once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3, rotate, relief, wetAt, systemScene, advance } from '../src/flight/world3d.js';
import { SpaceRenderer, detailWindow, warmCells, DETAIL_WARM, DETAIL_KEEP } from '../src/flight/render.js';
import { bodyTexture, texStats } from '../src/render/celestial.js';
import { defaultVersion, setDefaultVersion, TERRAIN_V1, TERRAIN_V2, TERRAIN_V3 } from '../src/flight/terrain-version.js';
import { hash } from '../src/render/gfx.js';
import { groundShots } from '../dev/gpu-ground-shots.js';
import { MW1_SEED } from '../src/space/world.js';
import { VIEWS, SYSTEMS, descentKm, DESCENT } from '../tools/surface-perf-views.mjs';

test('a world\'s texture is found the short way once made: a map world\'s sea test per sample builds no key and takes no long way', () => {
  const sc = systemScene(MW1_SEED, 'real:sol', data.space, 0); advance(sc, 0);
  const e = sc.byId.earth, t1 = bodyTexture(e.b, e.texSeed);
  assert.equal(bodyTexture(e.b, e.texSeed), t1, 'the same texture object');
  const before = texStats.slow;
  let wet = 0;
  for (let k = 0; k < 5000; k++) { const a = k * 0.0013; if (wetAt(e, v3.norm([Math.cos(a), Math.sin(a) * 0.6, Math.sin(a) * 0.8]))) wet++; }
  assert.ok(wet > 500 && wet < 4500, 'Earth has seas and land along the path');
  assert.ok(texStats.slow - before <= 1, `the long way taken ${texStats.slow - before} times in 5,000 samples`);
  // (another system's seed for the same record is another texture: the short way is the record's last key only)
  const other = bodyTexture(e.b, (e.texSeed || 0) + 1);
  assert.ok(other, 'a texture for another seed');
  assert.equal(bodyTexture(e.b, e.texSeed), t1, 'and back to the first, the same object');
});

test('the address\'s terrain version is read once and is the same as reading it each time; a tool\'s forced version still wins', () => {
  assert.equal(defaultVersion('?terrain=unified'), TERRAIN_V2);
  assert.equal(defaultVersion('?terrain=unified'), TERRAIN_V2);
  assert.equal(defaultVersion('?terrain=unified&terrainv=3'), TERRAIN_V3);
  assert.equal(defaultVersion('?terrainv=3'), TERRAIN_V1, 'version 3 needs the unified surface');
  assert.equal(defaultVersion(''), TERRAIN_V1);
  setDefaultVersion(TERRAIN_V3);
  try { assert.equal(defaultVersion(''), TERRAIN_V3); } finally { setDefaultVersion(null); }
  assert.equal(defaultVersion(''), TERRAIN_V1);
});

test('the close detail keeps only the cells with something in them (a cell whose dice say empty is never keyed), and its items are the same', async () => {
  const shot = (await groundShots(data)).find((x) => x.name === 'groundRover'), o = shot.opts(false), R = new SpaceRenderer(), near = R.groundBody(o), body = near.body;
  const eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB), Lb = rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin), overG = Math.max(0, near.alt - relief(body, nb));
  const tex = bodyTexture(body.b, o.scene.texSeed), sink = { rocks: [], plants: [] };
  R.detail(body, eyeB, Lb, { land: [160, 90, 60], dark: [90, 50, 40] }, o, overG, tex, { sink });
  const kept = R.detailCache.cells;
  assert.ok(sink.rocks.length > 0, 'rocks round the Beetle');
  let nulls = 0;
  for (const [k, v] of kept) {
    const [li, i, j] = k.split(':').map(Number);
    // (the layers' densities as detail() sets them for this world: a kept cell's dice passed its layer's)
    assert.ok(hash(i, j, (body.seed || 1) + li * 977) < 0.6, `cell ${k} is one whose dice could hold something`);
    if (v === null) nulls++;
  }
  assert.ok(nulls < kept.size / 2, `${nulls} of ${kept.size} kept cells empty (only the sea's and a city's)`);
  // (drawn again from a fresh renderer: the same rocks in the same order)
  const R2 = new SpaceRenderer(), sink2 = { rocks: [], plants: [] };
  R2.detail(body, eyeB, Lb, { land: [160, 90, 60], dark: [90, 50, 40] }, o, overG, tex, { sink: sink2 });
  assert.deepEqual(sink2.rocks.map((r) => r.key), sink.rocks.map((r) => r.key));
});

test('a layer\'s cells worked out ahead (a slice a frame) leave the window the same, and the frame it comes into reach then works out none', () => {
  let costly = 0;
  const kept = new Map();
  // (a cell with something costs what a few of the ground's heights do: 20 us)
  const cell = (i, j) => { if (!(hash(i, j, 5) < 0.4)) return null; const k = `${i}:${j}`; if (!kept.has(k)) { costly++; const t = performance.now(); while (performance.now() - t < 0.02); kept.set(k, { i, j }); } return kept.get(k); };
  const dth = 7 / 1000 / 6371, nCell = 25, ll = { lat: 0.61, lon: 0.33 };
  // (cold: the whole window in one frame)
  const coldDc = { wins: [] }, cold = detailWindow(coldDc, 0, ll, dth, nCell, (i, j) => (hash(i, j, 5) < 0.4 ? { i, j } : null));
  // (warmed over frames of DETAIL_WARM.ms each, then gathered)
  const dc = { wins: [] };
  let frames = 0, most = 0;
  for (; frames < 2000; frames++) {
    const c0 = costly;
    dc.warmUntil = performance.now() + DETAIL_WARM.ms;
    const done = warmCells(dc, 0, ll, dth, nCell, cell);
    most = Math.max(most, costly - c0);
    if (done) break;
  }
  assert.ok(frames > 1 && frames < 2000, `warmed over ${frames} frames`);
  // (the work a slice does, not its clock: a busy machine's pauses only make a slice do less. At most the budget's worth and the one step past it, 8 cells)
  assert.ok(most <= DETAIL_WARM.ms / 0.02 + 8, `at most ${most} costly cells in a slice (budget ${DETAIL_WARM.ms} ms, 20 us each)`);
  const before = costly, win = detailWindow(dc, 0, ll, dth, nCell, cell);
  assert.equal(costly, before, 'the window gathered with nothing left to work out');
  assert.deepEqual(win.rows.map((r) => [r.i, r.js]), cold.rows.map((r) => [r.i, r.js]), 'the same cells as a cold window');
  // (the eye moved past the kept cells: the warming starts again round it)
  const W0 = dc.warm[0];
  warmCells(dc, 0, { lat: ll.lat + dth * (DETAIL_KEEP + 2), lon: ll.lon }, dth, nCell, cell);
  assert.notEqual(dc.warm[0], W0);
});

test('the surface perf tool\'s views: each in a known system, the descent from 100 km to 100 m', () => {
  for (const [k, v] of Object.entries(VIEWS)) { assert.ok(SYSTEMS[v.system], `${k}: a system`); assert.ok(['cam', 'descent', 'rover', 'foot'].includes(v.kind), `${k}: a kind`); }
  assert.ok(Math.abs(descentKm(0) - 100) < 1e-9 && Math.abs(descentKm(DESCENT.seconds) - 0.1) < 1e-9);
  assert.ok(Math.abs(descentKm(DESCENT.seconds / 3) - 10) < 1e-6, 'even in the logarithm: 10 km a third of the way');
});
