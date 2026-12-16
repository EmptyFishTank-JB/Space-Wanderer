// The importer's track asset type (assetType "track": tools/track-import.mjs, run by tools/model-import.mjs): a synthetic track
// (tests/fixtures/track-fixture.mjs) imports cleanly into the module the tube racing will read, and each rule of the format is refused
// when it is broken: the loop closed in position, tangent and up, up unit and square to the line, hh >= 24 and hw >= hh, the 16 m
// bend, the markers on the line, the chunks' names and triangle budgets, the materials' roles, the textures' size.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url'; // (a folder's path from a file URL, below: .pathname is `/C:/...` on Windows)
import { importTrack, checkLine, checkMaterials, packChunks, nearestOnLine, LIMITS, ROLES } from '../tools/track-import.mjs';
import { assetTypeOf } from '../tools/model-import.mjs';
import { decodePng, encodePng } from '../tools/png.mjs';
import { pack } from '../src/walk/raster.js';
import { unpackChunk, trackTexture, chunksOf } from '../src/tracks/model.js';
import { make, write, ID } from './fixtures/track-fixture.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'track-'));
/** Import the fixture with an edit applied to its files (a function of { track, geometry, materials, textures }). */
const imp = (edit) => { const dir = write(path.join(tmp(), ID), make(edit)); return importTrack(ID, dir); };
const bad = (edit, re) => assert.throws(() => imp(edit), re);

test('the fixture imports cleanly: no warnings, a closed line, its markers on it, its chunks grouped by segment with their LOD and out flags', () => {
  const { track, warnings } = imp();
  assert.deepEqual(warnings, []);
  assert.equal(track.id, ID); assert.equal(track.line.points.length, 120);
  assert.ok(track.line.length > 370 && track.line.length < 385);
  assert.deepEqual(track.line.points.map((p) => p.s).slice(0, 2), [0, track.line.points[1].s]); assert.equal(track.line.points[0].s, 0);
  assert.deepEqual(new Set(track.line.points.map((p) => p.section)), new Set(['tube', 'half', 'trough']));
  assert.ok(track.line.points.some((p) => p.cage === true) && track.line.points.some((p) => p.cage === undefined));
  // the markers: start first, then by distance along the line; each says where it is on it
  assert.equal(track.markers[0].name, 'start'); assert.deepEqual(track.markers[0].p, [0, 0, 0]);
  const names = track.markers.map((m) => m.name);
  for (const n of ['check_1', 'check_3', 'pickup_boost_a', 'pickup_overcharge_a', 'grid_1', 'grid_8']) assert.ok(names.includes(n), n);
  const grid = track.markers.find((m) => m.name === 'grid_2'), pts = track.line.points.map((p) => [p.x, p.y, p.z]);
  assert.equal(grid.kind, 'grid'); assert.equal(grid.n, 2); assert.ok(nearestOnLine(pts, grid.p).d < 1e-6); assert.ok(grid.i === 117 || grid.i === 118, 'on the segment either side of its point');
  assert.equal(track.markers.find((m) => m.name === 'pickup_boost_a').kind, 'boost');
  assert.equal(track.markers.find((m) => m.name === 'pickup_overcharge_a').kind, 'overcharge');
  // the chunks
  assert.equal(track.chunks.length, 12); assert.equal(track.bySeg.length, 4);
  for (const e of track.bySeg) {
    const c = (i) => track.chunks[i];
    assert.deepEqual([c(e.near).lod, c(e.near).out, c(e.lod1).lod, c(e.lod1).out, c(e.nearOut).lod, c(e.nearOut).out], [0, false, 1, false, 0, true]);
    assert.equal(e.lod1Out, -1);
    assert.ok(c(e.lod1).tris < c(e.near).tris && c(e.near).seg === e.seg);
  }
  for (const c of track.chunks) assert.ok(c.r > 0 && c.c.length === 3 && c.at >= 0 && c.at < 120 && c.tris > 0);
  assert.deepEqual(track.matNames, ROLES.slice().sort((a, b) => 0)); // (the fixture has the six roles, in the roles' order)
});

test('the textures become the hulls\' texel format: { w, h, data (packed RGBA words), wrap }, the same words the rasters take; glass has its tint, a lamp its glow', () => {
  const { track } = imp(), M = track.materials;
  const png = decodePng(make().textures['wall.png']);
  assert.equal(M.wall.tex.w, 8); assert.equal(M.wall.tex.h, 8); assert.equal(M.wall.tex.wrap, true); assert.equal(M.wall.texture, 'wall.png');
  assert.equal(M.wall.tex.data.length, 64);
  for (let i = 0; i < 64; i++) assert.equal(M.wall.tex.data[i], pack([png.data[i * 4], png.data[i * 4 + 1], png.data[i * 4 + 2]], png.data[i * 4 + 3]) >>> 0);
  assert.deepEqual(M.wall.avg, [106, 110, 119]);
  assert.equal(M.floor_guide.tex, undefined); assert.equal(M.floor_guide.glow, 0); assert.equal(M.light_strip.glow, 1);
  assert.equal(M.glass.glass, true); assert.deepEqual(M.glass.tint, [74, 135, 155]); assert.equal(M.glass.alpha, 0.4); assert.equal(M.wall.glass, undefined);
  const t = trackTexture(track, 'wall'); assert.ok(t.data instanceof Uint32Array && t.w === 8 && t.wrap); assert.equal(trackTexture(track, 'wall'), t, 'once'); assert.equal(trackTexture(track, 'rail'), null);
});

test('the module is plain data the game can import, and unpacks into the polygons the export had: the same corners, the texels per vertex, the same materials', async () => {
  const dir = write(path.join(tmp(), ID), make()), { src, track } = importTrack(ID, dir);
  const { TRACK } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  assert.deepEqual(TRACK, JSON.parse(JSON.stringify(track)));
  assert.deepEqual(Object.keys(TRACK.source), ['track.json', 'geometry.json', 'materials.json']);
  const geo = make().geometry, byId = new Map(geo.exterior.map((r) => [r.id, r]));
  for (const part of geo.parts) {
    const chunk = TRACK.chunks.find((c) => c.name === part.name), polys = unpackChunk(TRACK, chunk);
    assert.equal(polys.length, part.faces.length);
    part.faces.forEach((id, k) => {
      const r = byId.get(id), p = polys[k];
      assert.deepEqual(p.pts.map((q) => q.map((v) => v + 0)), r.vertices.map((q) => q.map((v) => v + 0))); assert.equal(p.material, r.material);
      if (r.material === 'wall') { assert.equal(p.uv.length, r.vertices.length); p.uv.forEach((q, i) => { assert.ok(Math.abs(q[0] - r.uv[i][0] * 8) < 1e-3 && Math.abs(q[1] - r.uv[i][1] * 8) < 1e-3); }); } else assert.equal(p.uv, null);
    });
  }
  // (chunks for a segment: near or light by distance, the outside parts left out inside the closed tube)
  assert.deepEqual(chunksOf(TRACK, 1).map((c) => c.name), ['seg_001', 'seg_001_out']);
  assert.deepEqual(chunksOf(TRACK, 1, { inside: true }).map((c) => c.name), ['seg_001']);
  assert.deepEqual(chunksOf(TRACK, 1, { far: true }).map((c) => c.name), ['seg_001_lod1']);
  assert.deepEqual(chunksOf(TRACK, 9), []);
});

test('assetTypeOf tells a track folder from a vehicle\'s', () => {
  assert.equal(assetTypeOf(write(path.join(tmp(), ID), make())), 'track');
  assert.equal(assetTypeOf(path.join(fileURLToPath(new URL('.', import.meta.url)), '..', 'assets', 'models', 'hover-racer')), 'vehicle'); // (fileURLToPath and path.join, not the URL's .pathname: on Windows that is `/C:/...`, and assetTypeOf joins file names onto it)
});

// ───────── the ride line ─────────
test('a loop whose last point repeats the first is the same loop', () => {
  const a = imp().track, b = imp((f) => { f.track.points.push({ ...f.track.points[0] }); }).track;
  assert.deepEqual(b.line, a.line);
});
test('the loop is closed in position: a gap at the seam, a segment over 5 m or under 2 m, is refused', () => {
  bad((f) => { f.track.points.splice(112, 8); }, /closing segment .* does not close in position/);
  bad((f) => { f.track.points.splice(40, 1); }, /segment 39 to 40 is 6\.\d+ m long, not 2 to 5 m/);
  bad((f) => { f.track.points.splice(40, 0, { ...f.track.points[40], x: f.track.points[40].x + 0.1 }); }, /not 2 to 5 m/);
});
test('the loop is closed in tangent: a kink at the seam, or a sharp turn anywhere, is refused', () => {
  bad((f) => { const p = f.track.points; p[119] = { ...p[119], x: -3.1, y: -3, z: 0 }; }, /point 0: the line turns \d+\.\d degrees there, over 20 \(the seam: the loop does not close in tangent\)/);
  bad((f) => { const p = f.track.points; p[60] = { ...p[60], z: p[60].z + 2 }; }, /turns \d+\.\d degrees/);
});
test('the line may not bend tighter than 16 m: a 12 m circle is refused and a 16.5 m one passes', () => {
  const ring = (R, n) => ({ points: Array.from({ length: n }, (_, k) => { const a = (2 * Math.PI * k) / n; return { x: R * Math.sin(a), y: R * (1 - Math.cos(a)), z: 0, up: [0, 0, 1], tilt: 0, section: 'tube', hw: 30, hh: 24, n: 2 }; }), markers: { start: [0, 0, 0] } });
  assert.throws(() => checkLine(ring(12, 25)), /12\.\d m radius there, under 16 m/);
  assert.equal(checkLine(ring(16.5, 34)).points.length, 34);
  assert.equal(LIMITS.minRadius, 16);
});
test('up is a unit vector, square to the line, and turns smoothly round the loop (the seam too)', () => {
  bad((f) => { f.track.points[10].up = [0, 0, 1.2]; }, /point 10: up is not a unit vector/);
  bad((f) => { f.track.points[10].up = [0.5, 0, 0.8660254]; }, /point 10: up is not perpendicular to the line/);
  bad((f) => { f.track.points[119].up = f.track.points[119].up.map((v) => -v); }, /the seam \(point 119 to point 0\): up turns 179\.\d degrees: the loop does not close in up, over 12/);
  bad((f) => { const p = f.track.points[30]; const a = 25 * Math.PI / 180; /* (rolled about the line) */ p.up = rollUp(f.track.points, 30, a); }, /point 29 to 30: up turns 2\d\.\d degrees, over 12/);
});
function rollUp(pts, k, ang) { const n = pts.length, t = [pts[(k + 1) % n].x - pts[(k + n - 1) % n].x, pts[(k + 1) % n].y - pts[(k + n - 1) % n].y, pts[(k + 1) % n].z - pts[(k + n - 1) % n].z], l = Math.hypot(...t), u = t.map((v) => v / l), up = pts[k].up, s = [u[1] * up[2] - u[2] * up[1], u[2] * up[0] - u[0] * up[2], u[0] * up[1] - u[1] * up[0]]; return up.map((v, i) => v * Math.cos(ang) + s[i] * Math.sin(ang)); }
test('the section: hh at least 24, hw at least hh (an oval never lower than the round tube); a name, a number, a cage flag', () => {
  bad((f) => { f.track.points[5].hh = 23.9; }, /point 5: hh 23\.9 is under 24 m/);
  bad((f) => { f.track.points[5].hw = 23.9; f.track.points[5].hh = 24; }, /point 5: hw 23\.9 is under hh 24/);
  assert.ok(imp((f) => { f.track.points[5].hw = 24; }).track);
  bad((f) => { f.track.points[5].section = 'pipe'; }, /point 5: section "pipe" is not 'tube', 'half', 'trough'/);
  bad((f) => { f.track.points[5].n = 0.5; }, /point 5: n 0\.5 is under 1/);
  bad((f) => { delete f.track.points[5].tilt; }, /point 5: tilt must be a number/);
  bad((f) => { f.track.points[5].cage = 'yes'; }, /point 5: cage must be true or false/);
  bad((f) => { f.track.points[5].x = 'a'; }, /point 5: x, y, z must be numbers/);
  bad((f) => { f.track.points.length = 8; }, /too few/);
});
test('the markers: start at the origin, every one on the ride line, named as the format says, numbered without gaps', () => {
  bad((f) => { f.track.markers.check_1 = [0, 10, 0]; }, /marker check_1 is \d+\.\d+ m off the ride line/);
  bad((f) => { delete f.track.markers.start; }, /the marker "start" is missing/);
  bad((f) => { f.track.markers.start = [0, 0.2, 0]; }, /"start" is 0\.20 m from the origin/);
  bad((f) => { f.track.markers.finish = f.track.markers.start; }, /marker finish: not start/);
  bad((f) => { f.track.markers.grid_9 = f.track.markers.start; }, /marker grid_9: not start/);
  bad((f) => { delete f.track.markers.check_2; }, /check markers must be numbered from 1 without gaps \(check_2 is missing\)/);
  bad((f) => { delete f.track.markers.grid_3; }, /grid markers must be numbered from 1 without gaps/);
  bad((f) => { f.track.markers.check_1 = [1, 2]; }, /marker check_1: must be \[x, y, z\]/);
  // (a marker anywhere along a segment is on the line: not only at a point)
  const p = make().track.points, mid = [(p[7].x + p[8].x) / 2, (p[7].y + p[8].y) / 2, (p[7].z + p[8].z) / 2];
  assert.ok(imp((f) => { f.track.markers.pickup_boost_c = mid; }).track.markers.some((m) => m.name === 'pickup_boost_c' && m.i === 7));
});

// ───────── the mesh and the materials ─────────
test('the chunks\' names, parts and faces: seg_NNN with _lod1 and _out, numbered from 0, a near chunk for every segment, each face once, 4 decimals', () => {
  bad((f) => { f.geometry.parts[0].name = 'wall_0'; }, /part wall_0 is not a chunk name/);
  const drop = (f, re) => { const gone = new Set(f.geometry.parts.filter((p) => re.test(p.name)).flatMap((p) => p.faces)); f.geometry.parts = f.geometry.parts.filter((p) => !re.test(p.name)); f.geometry.exterior = f.geometry.exterior.filter((r) => !gone.has(r.id)); };
  bad((f) => drop(f, /^seg_002$/), /seg_002 has no near chunk/);
  bad((f) => drop(f, /^seg_001/), /numbered from 0 without gaps \(seg_001 is missing\)/);
  bad((f) => { f.geometry.parts[1].faces.push(f.geometry.parts[0].faces[0]); }, /is in two parts/);
  bad((f) => { f.geometry.parts[0].faces.pop(); }, /faces are in no part/);
  bad((f) => { f.geometry.parts[0].faces[0] = 'nope'; }, /names a face nope that is not there/);
  bad((f) => { f.geometry.exterior[0].vertices[0][0] += 0.00001; }, /more than 4 decimals/);
  bad((f) => { f.geometry.exterior[0].material = 'lava'; }, /material lava, not in materials\.json/);
  bad((f) => { f.geometry.exterior[0].vertices.pop(); f.geometry.exterior[0].vertices.pop(); }, /3 or more corners/);
  bad((f) => { f.geometry.assetType = 'vehicle'; }, /assetType is "vehicle", not "track"/);
  bad((f) => { f.geometry.parts.push({ ...f.geometry.parts[0] }); }, /chunk seg_000 twice/);
  const w = imp((f) => drop(f, /^seg_003_lod1$/)).warnings;
  assert.ok(w.some((m) => /seg_003 has no light chunk/.test(m)));
});
test('the triangle budgets are warnings: a near chunk over 3,000 triangles, a light chunk over 800; at the budget there is none', () => {
  const grow = (name, quads) => (f) => { const part = f.geometry.parts.find((p) => p.name === name), src = f.geometry.exterior.find((r) => r.id === part.faces[0]); for (let i = 0; i < quads; i++) { const id = `x${name}${i}`; f.geometry.exterior.push({ ...src, id }); part.faces.push(id); } };
  const tris = (t, name) => t.chunks.find((c) => c.name === name).tris;
  let r = imp(grow('seg_000', 1400)); // (330 + 2800 = 3130)
  assert.equal(tris(r.track, 'seg_000'), 3130); assert.ok(r.warnings.some((m) => /seg_000 has 3130 triangles, over 3000 for a near chunk/.test(m)));
  r = imp(grow('seg_000', 1335)); assert.equal(tris(r.track, 'seg_000'), 3000); assert.deepEqual(r.warnings, []);
  r = imp(grow('seg_001_lod1', 400)); assert.equal(tris(r.track, 'seg_001_lod1'), 848); assert.ok(r.warnings.some((m) => /seg_001_lod1 has 848 triangles, over 800 for a light chunk/.test(m)));
  r = imp(grow('seg_001_lod1', 376)); assert.equal(tris(r.track, 'seg_001_lod1'), 800); assert.deepEqual(r.warnings, []);
  r = imp(grow('seg_002_out', 1600)); assert.ok(r.warnings.some((m) => /seg_002_out has 3204 triangles, over 3000 for a near chunk/.test(m)), 'an outside chunk is a near one');
});
test('the materials are the roles: glass transparent with a tint, a light strip emissive, a PNG up to 64 x 64 with uv on the faces that use it', () => {
  const png = (w, h) => encodePng({ w, h, data: new Uint8Array(w * h * 4).fill(200) });
  bad((f) => { delete f.materials.materials.glass.tint; }, /glass: a transparent material needs a tint/);
  bad((f) => { f.materials.materials.glass.transparent = false; delete f.materials.materials.glass.tint; }, /glass must be transparent: true/);
  bad((f) => { f.materials.materials.wall.tint = '#ffffff'; }, /wall: a tint needs transparent: true/);
  bad((f) => { f.materials.materials.light_strip.emissive = false; }, /light_strip must be emissive: true/);
  bad((f) => { f.materials.materials.wall.color = 'red'; }, /wall\.color must be a color/);
  bad((f) => { f.textures['wall.png'] = png(65, 8); }, /textures\/wall\.png is 65x8, over 64x64/);
  bad((f) => { f.textures['wall.png'] = png(8, 65); }, /is 8x65, over 64x64/);
  assert.equal(imp((f) => { f.textures['wall.png'] = png(64, 64); }).track.materials.wall.tex.data.length, 4096);
  bad((f) => { delete f.textures['wall.png']; }, /textures\/wall\.png is not there/);
  bad((f) => { f.textures['wall.png'] = Buffer.from('nope'); }, /textures\/wall\.png:/);
  bad((f) => { f.materials.materials.wall.texture = '../x.png'; }, /wall\.texture must be a PNG file name in textures\//);
  bad((f) => { const r = f.geometry.exterior.find((q) => q.material === 'wall'); delete r.uv; }, /has a textured material \(wall\) and no uv/);
  bad((f) => { const r = f.geometry.exterior.find((q) => q.material === 'wall'); r.uv.pop(); }, /uv must be one \[u, v\] a corner/);
  // (a material outside the roles is kept, with a warning; a missing role is a warning too)
  const w = imp((f) => { f.materials.materials.moss = { color: '#336633' }; delete f.materials.materials.rail; f.geometry.exterior.forEach((r) => { if (r.material === 'rail') r.material = 'moss'; }); }).warnings;
  assert.ok(w.some((m) => /material "moss" is not one of the roles/.test(m)) && w.some((m) => /no material for the role rail/.test(m)));
});
test('the track\'s id is its folder\'s and in all three files', () => {
  bad((f) => { f.track.id = 'other'; }, /the track says it is other/);
  bad((f) => { f.geometry.track.id = 'other'; }, /track\.id must be fixture-loop/);
  bad((f) => { f.track.assetType = 'vehicle'; }, /track\.json: assetType is "vehicle"/);
});
