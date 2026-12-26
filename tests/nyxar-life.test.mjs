// Nyxar's own animals (src/fauna/nyxar.js, tools/blender/nyxar_fauna.py, from assets/concepts/nyxar/) and the fog in its canyons (src/flight/canyon-fog.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { systemScene, relief, v3, atLatLon } from '../src/flight/world3d.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { SPECIES_HERD, herdSpeciesOf, fliersOf, herdAt, wander, nearLiquid, Herds } from '../src/flight/herds.js';
import { NYXAR_HERDS, NYXAR_FLIERS, NYXAR_COLORS, inCanyon } from '../src/fauna/nyxar.js';
import { loadHerdModels, herdInstances } from '../src/flight/gpu-herds.js';
import { faunaModel } from '../src/fauna/herd-warm.js';
import { wildFliers } from '../src/flight/wild-herds.js';
import { lakeWet, regionsOf } from '../src/flight/lakes.js';
import { canyonsOf, floorOf, topOf, canyonFogAt, canyonFogSlots, canyonFogKnobs, canyonGain } from '../src/flight/canyon-fog.js';
import { importRigid } from '../tools/fauna-import.mjs';

const sp = data.space, GAUSS = 'mw1:-1.0.0.11';
function scene(version) {
  setDefaultVersion(version);
  const sc = systemScene(SEED, GAUSS, sp, 1e6);
  setDefaultVersion(null);
  return sc;
}
const SC = scene(3), N = SC.byId.pnm, IDS = ['nyxar-tarstrider', 'nyxar-tarback', 'nyxar-misthound', 'nyxar-skimmer'];
const ALL = [...Object.values(NYXAR_HERDS), ...Object.values(NYXAR_FLIERS)];

test('the four animals: exports within budget, in step with their data modules, and each with a level for near, middle and far', () => {
  const budget = { 'nyxar-tarstrider': [18000, 2500, 500], 'nyxar-tarback': [9000, 1200, 350], 'nyxar-misthound': [12000, 1500, 350], 'nyxar-skimmer': [8000, 1200, 350] };
  for (const id of IDS) {
    const { src, model } = importRigid(id, new URL(`../assets/fauna/${id}/`, import.meta.url).pathname);
    assert.equal(src, fs.readFileSync(new URL(`../src/fauna/data/${id}.js`, import.meta.url), 'utf8'), `${id}: data module behind its export`);
    model.lods.forEach((l, k) => assert.ok(l.tris <= budget[id][k] && l.tris > 100, `${id} lod${k}: ${l.tris}`));
    assert.ok(NYXAR_COLORS[id]);
  }
});

test('Nyxar has its own species; no other world has them, and Kelvaris keeps the Frosthorn alone', () => {
  assert.deepEqual(herdSpeciesOf(N).map((s) => s.id), ['nyxar-tarstrider', 'nyxar-tarback', 'nyxar-misthound']);
  assert.deepEqual(fliersOf(N).map((s) => s.id), ['nyxar-skimmer']);
  assert.deepEqual(herdSpeciesOf(SC.byId.p4k).map((s) => s.id), ['frosthorn']);
  for (const b of SC.bodies.filter((b) => b.id !== 'pnm')) assert.equal(fliersOf(b).length, 0, b.id);
  assert.equal(SPECIES_HERD.frosthorn.stride, undefined, 'the Frosthorn keeps its own gait');
});

test('the models stand on the ground at their sizes; the rig poses every part', async () => {
  await loadHerdModels(ALL);
  const size = { 'nyxar-tarstrider': [10, 12, 7, 8.2], 'nyxar-tarback': [2.6, 3.6, 1, 2], 'nyxar-misthound': [2.6, 3.6, 1.5, 2], 'nyxar-skimmer': [3.5, 4.4, 0.4, 1] };
  for (const s of ALL) {
    const m = faunaModel(s), [l0, l1, h0, h1] = size[s.id];
    assert.equal(m.levels.length, 3);
    assert.ok(m.dimensions.length > l0 && m.dimensions.length < l1, `${s.id} length ${m.dimensions.length}`);
    assert.ok(m.dimensions.height > h0 && m.dimensions.height < h1, `${s.id} height ${m.dimensions.height}`);
    if (!s.flier) for (const p of m.levels[0]) for (const q of p.pts) assert.ok(q[2] >= 0);
    const row = s.pose(m.bones, { phase: 0.3, walk: 1, graze: 0.5, flap: 1 }, null);
    assert.equal(row.length, m.bones.length * 12);
    assert.ok(row.every(Number.isFinite));
  }
});

test('herds: from the seed alone, the Mist Hounds mostly in the canyons', () => {
  const near = (sp_, i0, j0, r = 14) => { const out = []; for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) { const h = herdAt(N, sp_, i, j); if (h) out.push(h); } return out; };
  const cell = (s, lat, lon) => { const dth = s.cellM / 1000 / N.R, i = Math.floor(lat / dth); return [i, Math.floor(lon / (dth / Math.cos((i + 0.5) * dth)))]; };
  const rad = Math.PI / 180, hounds = near(NYXAR_HERDS.misthound, ...cell(NYXAR_HERDS.misthound, 62.05 * rad, -7.57 * rad));
  assert.ok(hounds.length > 20);
  assert.ok(hounds.filter((h) => inCanyon(N, h.n)).length / hounds.length > 0.5);
  const again = near(NYXAR_HERDS.misthound, ...cell(NYXAR_HERDS.misthound, 62.05 * rad, -7.57 * rad));
  assert.deepEqual(again.map((h) => [h.id, h.count]), hounds.map((h) => [h.id, h.count]));
  const m = hounds[0].members[0];
  assert.deepEqual(wander(N, hounds[0], m, 100), wander(N, again[0], again[0].members[0], 100));
});

test('herds keep off the lakes (which the ground of versions 1 and 2 has)', () => {
  const B = scene(2).byId.pnm, H = NYXAR_HERDS.tarback, lake = regionsOf(B)[1];
  assert.ok(lakeWet(B, lake.c) && nearLiquid(B, lake.c, 5));
  const dth = H.cellM / 1000 / B.R, lat = Math.asin(v3.dot(lake.c, B.basis[2])), lon = Math.atan2(v3.dot(lake.c, B.basis[1]), v3.dot(lake.c, B.basis[0]));
  const i0 = Math.floor(lat / dth), r = Math.ceil(lake.r / H.cellM) + 6;
  let n = 0;
  for (let i = i0 - r; i <= i0 + r; i++) {
    const dph = dth / Math.cos((i + 0.5) * dth), j0 = Math.floor(lon / dph);
    for (let j = j0 - r; j <= j0 + r; j++) { const h = herdAt(B, H, i, j); if (h) { n++; assert.ok(!lakeWet(B, h.n) && !nearLiquid(B, h.n, H.margin), h.id); } }
  }
  assert.ok(n > 3, `${n} herds round the lake`);
});

test('the pictures\' animals: herds and skimmer flocks become instances', async () => {
  await loadHerdModels(ALL);
  const n = atLatLon(N, (62.05 * Math.PI) / 180, (-7.57 * Math.PI) / 180), eye = v3.mul(n, N.R + relief(N, n) + 0.02);
  const herds = new Herds().frame(N, eye, 100);
  assert.ok(herds.length > 0);
  const flock = [];
  for (let i = 0; i < 40 && !flock.length; i++) { const p = v3.norm(v3.add(n, v3.mul(herds[0].herd.north, (i * 700) / (N.R * 1000)))); wildFliers({ flier: NYXAR_FLIERS.skimmer }, N, v3.mul(p, N.R + relief(N, p) + 0.03), 100, flock); }
  assert.ok(flock.length > 0 && flock.every((a) => a.sp.id === 'nyxar-skimmer'));
  const frame = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], L: [0, 0, 1] };
  assert.ok(herdInstances(herds, frame, eye, 300).length > 0);
});

test('the canyon fog: only on version 3, filling the floors under the rims at dawn, thin by day, nowhere else', () => {
  assert.equal(canyonsOf(scene(1).byId.pnm).length, 0, 'no canyons, no sheets, on the default ground');
  assert.deepEqual(canyonFogSlots(scene(1).byId.pnm, [0, 0, 1]), new Array(28).fill(0));
  assert.equal(canyonFogKnobs(SC.byId.p4k), null, 'Kelvaris has none');
  assert.equal(canyonGain(0.05), 1);
  assert.ok(canyonGain(0.8) < 0.2);
  const list = canyonsOf(N), R = N.R * 1000, K = canyonFogKnobs(N);
  assert.equal(list.length, 9);
  for (const g of list) {
    const at = (x, y) => v3.norm([0, 1, 2].map((k) => g.c[k] * R + g.d[k] * x + g.t[k] * y));
    floorOf(N, g);
    const top = topOf(N, g, 0), floor = relief(N, at(0, 0)) * 1000, rim = Math.min(relief(N, at(g.floorHalf + 1800, 0)), relief(N, at(-g.floorHalf - 1800, 0))) * 1000;
    assert.ok(top > floor + 40, `${g.name}: the middle's floor ${floor.toFixed(0)} under the fog's top ${top.toFixed(0)}`);
    assert.ok(top < rim - 100, `${g.name}: the top ${top.toFixed(0)} well under the rim ${rim.toFixed(0)}`);
    assert.ok(canyonFogAt(N, at(0, 0), floor + 5, 0.05) > 0.8 * K.density, `${g.name} fills at dawn`);
    assert.ok(canyonFogAt(N, at(0, 0), floor + 5, 0.8) < 0.3 * K.density, `${g.name} thin by day`);
    assert.equal(canyonFogAt(N, at(g.half + 500, 0), floor, 0.05), 0, `${g.name}: none past the walls`);
    assert.equal(canyonFogAt(N, at(0, g.len + 500), floor, 0.05), 0, `${g.name}: none past the ends`);
    assert.equal(canyonFogAt(N, at(0, 0), rim + 50, 0.05), 0, `${g.name}: none at the rim`);
  }
  // the card's numbers: the canyon the eye is over comes first, its middle and top
  const g = list[2], map = (v) => [0, 1, 2].map((k) => v3.dot(v, N.basis[k])), out = canyonFogSlots(N, map(g.c));
  assert.equal(out[0], K.density);
  assert.ok(Math.abs(out[7] - topOf(N, g, 0)) < 1e-6 && Math.abs(out[11] - g.half) < 1e-6);
  map(g.c).forEach((v, k) => assert.ok(Math.abs(out[4 + k] - v) < 1e-9));
});
