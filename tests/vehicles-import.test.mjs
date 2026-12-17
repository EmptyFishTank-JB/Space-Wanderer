// The Blender-made vehicles (assets/models/): brought in complete by tools/model-import.mjs, as src/vehicles/data/<id>.js, and
// unpacked by src/vehicles/model.js into the same polygons: every face, every corner, the materials, the nozzles, the pivots and the
// landmarks. The module is the exports' as they are now (their SHA-1s match: rerun the import when they change), and the importer
// refuses what the format does not allow.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { importModel, packGeometry } from '../tools/model-import.mjs';
import { MODEL as RACER } from '../src/vehicles/data/hover-racer.js';
import { MODEL as SAUCER } from '../src/vehicles/data/hover-saucer.js';
import { unpack, modelOf, craftSpec, craftId, cycleCraft, CRAFT, DEFAULT_CRAFT, isVehicle } from '../src/vehicles/model.js';

const IDS = { 'hover-racer': RACER, 'hover-saucer': SAUCER };
const dir = (id) => new URL(`../assets/models/${id}/`, import.meta.url);
const read = (id, f) => JSON.parse(fs.readFileSync(new URL(f, dir(id)), 'utf8'));

test('the module is made from the exports as they are now (their SHA-1s match); if this fails, run: node tools/model-import.mjs', () => {
  for (const [id, M] of Object.entries(IDS)) {
    for (const f of ['geometry.json', 'geometry-lod1.json', 'materials.json']) {
      const sha = crypto.createHash('sha1').update(fs.readFileSync(new URL(f, dir(id)))).digest('hex');
      assert.equal(M.source[f], sha, `${id}/${f}`);
    }
    assert.deepEqual(importModel(id).model, M, `${id}: the module is what the importer makes`);
  }
});

test('the import is complete: every exterior polygon of the full and the light model, with its id, material and corners, to the last decimal', () => {
  for (const [id, M] of Object.entries(IDS)) {
    for (const [lod, file] of [[0, 'geometry.json'], [1, 'geometry-lod1.json']]) {
      const geo = read(id, file), got = unpack(M, lod);
      assert.equal(got.length, geo.exterior.length, `${id} lod ${lod}: polygons`);
      const by = new Map(got.map((g) => [g.id, g]));
      assert.equal(by.size, got.length, 'ids are unique');
      for (const r of geo.exterior) {
        const g = by.get(r.id);
        assert.ok(g, `${id} ${r.id} is in`);
        assert.equal(g.material, r.material, `${r.id} material`);
        assert.deepEqual(g.vertices.map((v) => v.map((c) => +c.toFixed(4))), r.vertices, `${r.id} corners, in order`);
      }
      // (and every part, with its faces)
      for (const part of geo.parts) assert.deepEqual(got.filter((g) => g.part === part.name).map((g) => g.id), part.faces, `${id} part ${part.name}`);
    }
  }
});

test('the numbers a race wants come over whole: landmarks, nozzles, pivots, materials (emissive and alpha marked), the sizes the models are said to have', () => {
  for (const [id, M] of Object.entries(IDS)) {
    const geo = read(id, 'geometry.json'), mats = read(id, 'materials.json').materials;
    assert.equal(M.id, id);
    assert.deepEqual(M.landmarks, geo.ship.landmarks); assert.deepEqual(M.nozzles, geo.ship.nozzles); assert.deepEqual(M.pivots, geo.ship.pivots);
    assert.deepEqual(M.bounds, geo.ship.bounds); assert.deepEqual(M.dimensions, geo.ship.dimensions);
    assert.deepEqual(Object.keys(M.materials), Object.keys(mats));
    for (const [k, m] of Object.entries(mats)) {
      assert.equal(M.materials[k].color, m.color, k);
      assert.equal(!!M.materials[k].emissive, !!m.emissive, `${k} emissive`);
      assert.equal(M.materials[k].alpha, m.alpha, `${k} alpha`);
    }
    for (const k of ['thrust_glow', 'lamp', 'screen']) assert.ok(M.materials[k] && M.materials[k].emissive, `${id} ${k} glows`);
    assert.ok(M.materials.glass.alpha < 1);
    // the landmarks say where things are in the meters of the frame: the seat ahead of the center of gravity and above it, the chase camera behind and above, the clearance 1.6
    const L = M.landmarks;
    assert.equal(L.hover.clearance, 1.6);
    assert.ok(L.seat[0] > L.cog[0] && L.seat[2] > L.cog[2] && L.chase[0] < -10 && L.chase[2] > L.seat[2]);
    assert.ok(L.collision.boxes.length >= 5);
    // the dimensions: the bounds' own, to the millimeter
    const [lo, hi] = M.bounds;
    assert.ok(Math.abs(M.dimensions.length - (hi[0] - lo[0])) < 0.002 && Math.abs(M.dimensions.beam - (hi[1] - lo[1])) < 0.002 && Math.abs(M.dimensions.height - (hi[2] - lo[2])) < 0.002);
    assert.equal(lo[2], 0, 'the origin on the ground under the skids');
    // every nozzle is turned by exactly one pivot, which names parts that exist
    for (const z of M.nozzles) assert.equal(M.pivots.filter((p) => p.nozzles.includes(z.id)).length, 1, z.id);
    const parts = new Set(geo.parts.map((p) => p.name));
    for (const p of M.pivots) for (const n of p.parts) assert.ok(parts.has(n), `${p.id} turns ${n}`);
  }
  assert.equal(RACER.nozzles.length, 6); assert.equal(SAUCER.nozzles.length, 4);
});

test('the importer refuses what the format does not allow: another asset type, an unknown material, a face in no part, a coordinate that would be rounded', () => {
  const geo = read('hover-racer', 'geometry.json'), names = Object.keys(read('hover-racer', 'materials.json').materials);
  const copy = () => JSON.parse(JSON.stringify(geo));
  assert.doesNotThrow(() => packGeometry(copy(), names, 'ok'));
  assert.throws(() => packGeometry({ ...copy(), assetType: 'ship' }, names, 'x'), /not "vehicle"/);
  { const g = copy(); g.exterior[0].material = 'chrome'; assert.throws(() => packGeometry(g, names, 'x'), /chrome/); }
  { const g = copy(); g.parts[0].faces.pop(); assert.throws(() => packGeometry(g, names, 'x'), /in no part/); }
  { const g = copy(); g.exterior[0].vertices[0][0] += 0.00001234; assert.throws(() => packGeometry(g, names, 'x'), /4 decimals/); }
});

test('the craft to choose from: the placeholder, the racer, the saucer; the racer by default; any spelling of a name finds its craft', () => {
  assert.deepEqual(CRAFT.map((c) => c.id), ['placeholder', 'hover-racer', 'hover-saucer', 'hover-sphere', 'hover-talon', 'hover-outrigger', 'hover-eleven', 'hover-pill']); // (the sphere added to the choice, then the four hulls of the Blender session)
  assert.equal(DEFAULT_CRAFT, 'hover-racer');
  for (const [s, id] of [['hover-racer', 'hover-racer'], ['RACER', 'hover-racer'], ['saucer', 'hover-saucer'], ['Hover-Saucer', 'hover-saucer'], ['placeholder', 'placeholder'], ['', 'hover-racer'], [null, 'hover-racer'], ['nonsense', 'hover-racer']]) assert.equal(craftId(s), id, String(s));
  assert.equal(cycleCraft('placeholder'), 'hover-racer'); assert.equal(cycleCraft('hover-racer'), 'hover-saucer'); assert.equal(cycleCraft('hover-saucer'), 'hover-sphere'); assert.equal(cycleCraft('hover-sphere'), 'hover-talon'); assert.equal(cycleCraft('hover-pill'), 'placeholder'); // (the sphere now comes after the saucer; the four newer hulls after it, the placeholder after them) assert.equal(cycleCraft('hover-racer', -1), 'placeholder');
  assert.ok(isVehicle('hover-racer') && isVehicle('hover-saucer') && !isVehicle('placeholder') && !isVehicle(undefined));
  assert.equal(modelOf('placeholder'), null); assert.equal(craftSpec('placeholder'), null);
  // what the handling takes: the clearance from the landmark, a knock radius between a body's width and the full beam
  for (const id of Object.keys(IDS)) { const s = craftSpec(id); assert.equal(s.hover, 1.6); assert.ok(s.radius > 2.5 && s.radius < s.beam / 2, `${id} radius ${s.radius}`); }
});
