// The editor's files (src/editor/io.js): a design saved as versioned JSON text and loaded back checked; exported
// in the ship proposals' shape (geometry.json and materials.json, as tools/ship-import.mjs reads them): exterior
// polygons in the ship's frame after every transform, flat, convex and wound outward, with the finishes they use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as D from '../src/editor/design.js';
import * as P from '../src/editor/prefabs.js';
import { saveDesign, loadDesign, exportProposal } from '../src/editor/io.js';
import { rotateObjects, mirrorObjects } from '../src/editor/transform.js';
import { addSnap } from '../src/editor/snaps.js';
import { addAxis } from '../src/editor/axes.js';
import { addFinish, newFinish, validateFinish } from '../src/editor/textures.js';
import { faceNormal, faceArea, isConvexFace, facePlanarity, meshVolume } from '../src/editor/mesh.js';
import { qAxisAngle, DEG, sub, dot } from '../src/editor/vec.js';
import { partFaces, normalOf } from '../src/ships/build.js';
import { materialSet, uvsOf } from '../src/ships/materials.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const center = (pts) => pts.reduce((s, p) => s.map((v, k) => v + p[k] / pts.length), [0, 0, 0]);
const loopOf = (pts) => pts.map((_, i) => i);
/** The volume a set of exterior polygons closes round (positive when they face out). */
function volumeOf(polys) {
  const vertices = [], faces = polys.map((e) => ({ loop: e.vertices.map((v) => vertices.push(v) - 1) }));
  return meshVolume({ vertices, faces });
}

function sample() {
  const d = D.createDesign({ name: 'Test Cutter' });
  addFinish(d, 'hull_blue', newFinish({ label: 'Hull blue', color: '#335577' }));
  const hull = D.addPrimitive(d, 'box', { size: [6, 2, 1.5] }, { finish: 'hull_blue', mass: 3000 });
  const nose = D.addPrimitive(d, 'wedge', { size: [2, 2, 1.5] }, { transform: { position: [4, 0, 0] }, mass: 400 });
  const fin = D.addSweep(d, { profile: [[0, 0], [1, 0], [0.2, 0.6]], path: [[0, 0, 0], [0, 0.05, 0]] }, { transform: { position: [-2, 0, 0.75], rotation: qAxisAngle([1, 0, 0], 0) } });
  addSnap(d, hull, { name: 'Dorsal', position: [0, 0, 0.75], direction: [0, 0, 1] });
  addAxis(d, fin, { name: 'Trim', origin: [0, 0, 0], direction: [0, 1, 0], min: -10, max: 10 });
  const pod = P.makePrefab(d, [D.addPrimitive(d, 'cylinder', { radius: 0.3, height: 1.2, sides: 8 }, { transform: { position: [0, 1.5, 0], rotation: qAxisAngle([0, 1, 0], 90 * DEG) } })], { name: 'Pod' });
  const twin = P.placeInstance(d, pod.prefab, { position: [0, -1.5, 0] }).id;
  return { d, hull, nose, fin, pod, twin };
}

test('a design saved and loaded back is the same text; the id counter goes on past every id', () => {
  const { d } = sample(), text = saveDesign(d);
  const r = loadDesign(text);
  assert.ok(r.ok, r.reason);
  assert.deepEqual(r.warnings, []);
  assert.equal(saveDesign(r.design), text);
  const data = JSON.parse(text);
  assert.equal(data.format, 'space-wanderer-design');
  assert.equal(data.schema, 1);
  // an older file without the counter, or a stale one: new ids never clash
  delete data.nextId;
  const again = loadDesign(JSON.stringify(data)).design;
  const ids = new Set([...again.objects, ...again.prefabs.flatMap((p) => p.objects)].map((o) => o.id));
  assert.ok(!ids.has(D.newId(again)));
  // missing fields are filled
  const bare = loadDesign(JSON.stringify({ format: 'space-wanderer-design', schema: 1, objects: [{ id: 'o1', mesh: null }] }));
  assert.ok(bare.ok, bare.reason);
  assert.deepEqual(bare.design.objects[0].transform, { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
  assert.equal(bare.design.nextId, 2);
});

test('a file that is not a design, is from a newer editor, or does not hold together is refused with the reason', () => {
  const { d } = sample(), good = JSON.parse(saveDesign(d));
  const bad = (change) => loadDesign(JSON.stringify(change(JSON.parse(JSON.stringify(good)))));
  assert.match(loadDesign('{nope').reason, /not JSON/);
  assert.match(loadDesign('{"format":"other"}').reason, /not a design file/);
  assert.match(bad((x) => ({ ...x, schema: 2 })).reason, /newer editor/);
  assert.match(bad((x) => { x.objects[1].id = x.objects[0].id; return x; }).reason, /used twice/);
  assert.match(bad((x) => { x.objects[0].parent = 'o404'; return x; }).reason, /parent that isn't there/);
  assert.match(bad((x) => { x.objects[0].parent = x.objects[1].id; x.objects[1].parent = x.objects[0].id; return x; }).reason, /inside itself/);
  assert.match(bad((x) => { x.objects[0].prefab = 'p404'; return x; }).reason, /prefab that isn't there/);
  assert.match(bad((x) => { x.prefabs[0].objects.push({ ...x.prefabs[0].objects[0], id: 'o900', prefab: x.prefabs[0].id, mesh: null }); return x; }).reason, /holds itself/);
  assert.match(bad((x) => { x.objects[0].mesh.faces[0].loop[0] = 99; return x; }).reason, /out of range/);
  assert.match(bad((x) => { x.objects[0].transform.scale = [1, 0, 1]; return x; }).reason, /zero scale/);
  const w = bad((x) => { x.objects[0].mesh.faces[0].finish = 'gone'; return x; });
  assert.ok(w.ok);
  assert.match(w.warnings.join(), /finish that isn't in the design \(gone\)/);
});

test('exported as a proposal: the shape the game reads, every polygon flat, convex and wound outward', () => {
  const { d } = sample();
  rotateObjects(d, [d.objects[1].id], { axis: 'z', angle: 30, pivot: 'origin' });
  const out = exportProposal(d, { role: 'Test hull', revision: 2 });
  const g = out.geometry, latch = JSON.parse(fs.readFileSync(new URL('../proposals/latchwing/geometry.json', import.meta.url), 'utf8'));
  for (const k of ['schema', 'ship', 'exterior', 'rooms', 'portals', 'windows', 'interior', 'interactions', 'spawn', 'landmarks']) assert.ok(k in g, k);
  for (const k of ['id', 'name', 'role', 'axes', 'units', 'bounds', 'dimensions', 'revision']) assert.deepEqual(typeof g.ship[k], typeof latch.ship[k], k);
  assert.equal(g.ship.id, 'test_cutter');
  assert.deepEqual(g.ship.axes, latch.ship.axes);
  assert.equal(g.ship.mass, 3400);
  assert.deepEqual(Object.keys(g.exterior[0]), Object.keys(latch.exterior[0]));
  const ids = new Set(g.exterior.map((e) => e.id));
  assert.equal(ids.size, g.exterior.length);
  for (const e of g.exterior) {
    assert.ok(e.vertices.length >= 3);
    assert.ok(facePlanarity(e.vertices, loopOf(e.vertices)) < 1e-4, `${e.id} flat`);
    assert.ok(isConvexFace(e.vertices, loopOf(e.vertices)), `${e.id} convex`);
    assert.ok(faceArea(e.vertices, loopOf(e.vertices)) > 0);
  }
  // each part's faces outward from its middle, and together closed round its volume
  for (const p of g.parts) {
    const polys = g.exterior.filter((e) => p.faces.includes(e.id)), all = polys.flatMap((e) => e.vertices), c = center(all);
    if (p.name.startsWith('Box') || p.name.startsWith('Cylinder')) for (const e of polys) assert.ok(dot(faceNormal(e.vertices, loopOf(e.vertices)), sub(center(e.vertices), c)) > 0, `${e.id} outward`);
    assert.ok(volumeOf(polys) > 0, `${p.name} outward overall`);
  }
  near(volumeOf(g.exterior.filter((e) => g.parts[0].faces.includes(e.id))), 6 * 2 * 1.5, 1e-6);
  // the instance's pod and the prefab's own: both there, through their transforms
  const pods = g.parts.filter((p) => p.name.startsWith('Cylinder'));
  assert.equal(pods.length, 2);
  assert.ok(pods.some((p) => p.id.includes('/')));
  // the bounds: the hull's ends, the nose's tip, the pods' sides
  assert.deepEqual(g.ship.bounds[0][0], -3);
  assert.ok(g.ship.bounds[1][1] > 1.7 && g.ship.bounds[0][1] < -1.7);
  // the finishes the faces use, and only those, each sound
  assert.deepEqual(Object.keys(out.materials.materials).sort(), ['hull_blue', 'steel']);
  assert.equal(out.materials.format, 'test_cutter-materials');
  for (const f of Object.values(out.materials.materials)) assert.deepEqual(validateFinish(f), []);
  assert.deepEqual(g.axes.map((a) => [a.name, a.min, a.max]), [['Trim', -10, 10]]);
  assert.deepEqual(out.warnings, []);
  // the files as text, parsed back the same
  assert.deepEqual(JSON.parse(out.files['geometry.json']), g);
  assert.deepEqual(JSON.parse(out.files['materials.json']), out.materials);
});

test("the export goes through the game's own builder and finishes as a proposal's hull does", () => {
  const { d } = sample(), { geometry: g, materials } = exportProposal(d), set = materialSet(materials.materials);
  for (const e of g.exterior) {
    const [f] = partFaces(e);
    assert.ok(f.flat);
    const n = normalOf(f.pts), m = faceNormal(e.vertices, loopOf(e.vertices));
    near(dot(n, m), 1, 1e-6);
    const uv = uvsOf(f, set.get(f.m));
    assert.ok(uv && uv.every((q) => q.every(Number.isFinite)));
  }
  // what tools/ship-import.mjs reads off a proposal
  assert.equal(typeof g.ship.name, 'string');
  assert.ok(Array.isArray(g.interior) && Array.isArray(g.rooms) && g.exterior.length > 0);
});

test('a mirrored part exports wound outward; a concave face is split into convex pieces of the same area', () => {
  const d = D.createDesign();
  const w = D.addPrimitive(d, 'wedge', { size: [1, 1, 1] }, { transform: { position: [0, 2, 0] } });
  mirrorObjects(d, [w], { axis: 'y', pivot: 'world' });
  const L = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
  D.addPrimitive(d, 'prism', { outline: L, height: 0.2 }, { transform: { position: [5, 0, 0] } });
  const g = exportProposal(d).geometry;
  const wedgeFaces = g.exterior.filter((e) => g.parts[0].faces.includes(e.id)), c = center(wedgeFaces.flatMap((e) => e.vertices));
  assert.ok(c[1] > 0); // (edited: mirrored to the design's -Y, south, which is starboard: +Y in the game's frame)
  for (const e of wedgeFaces) assert.ok(dot(faceNormal(e.vertices, loopOf(e.vertices)), sub(center(e.vertices), c)) > 0, `${e.id} outward`);
  const caps = g.exterior.filter((e) => /^prism_1_[01](_\d)?$/.test(e.id));
  assert.ok(caps.length > 2, 'the L-shaped caps split');
  near(caps.reduce((s, e) => s + faceArea(e.vertices, loopOf(e.vertices)), 0), 2 * 3, 1e-9);
  assert.ok(caps.every((e) => isConvexFace(e.vertices, loopOf(e.vertices))));
  // nothing to export
  assert.match(exportProposal(D.createDesign()).warnings.join(), /nothing to export/);
});
