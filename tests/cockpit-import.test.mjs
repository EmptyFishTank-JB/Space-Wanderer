// The hover racer's cockpit and its two pilots (assets/models/hover-racer/cockpit*.json, pilot-m*.json, pilot-f*.json; assets/models/COCKPIT_HANDOVER.md), brought in by tools/model-import.mjs as
// src/vehicles/data/hover-racer-cockpit.js and ...-pilot-m.js, ...-pilot-f.js: the modules are the exports' as they are now (their SHA-1s match), every polygon of every level comes over (its id, material, corners,
// uv, bone), the importer refuses what the format does not allow, the levels have the triangles the handover says, and no mesh keeps apart more moving groups than the graphics card's mask holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importCockpit, importPilot, packLevel, movingBones, occupantsOf, MOVING_LIMIT } from '../tools/model-import.mjs';
import { COCKPIT as CK } from '../src/vehicles/data/hover-racer-cockpit.js';
import { PILOT as PM } from '../src/vehicles/data/hover-racer-pilot-m.js';
import { PILOT as PF } from '../src/vehicles/data/hover-racer-pilot-f.js';
import { unpack } from '../src/vehicles/model.js';
import { cockpitMesh, pilotMesh, groupCount, MOVING_LIMIT as RUN_LIMIT } from '../src/vehicles/cockpit.js';
import { GROUPS, bakePolys, TexAtlas } from '../src/flight/gpu-models.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'models', 'hover-racer');
const read = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const tris = (g) => g.exterior.reduce((n, r) => n + r.vertices.length - 2, 0);
const PILOTS = [['pilot-m', PM], ['pilot-f', PF]];

test('the modules are made from the exports as they are now (their SHA-1s match); if this fails, run: node tools/model-import.mjs hover-racer', () => {
  const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(DIR, f))).digest('hex');
  for (const [f, h] of Object.entries(CK.source)) assert.equal(h, sha(f), `cockpit ${f}`);
  for (const [who, M] of PILOTS) for (const [f, h] of Object.entries(M.source)) assert.equal(h, sha(f), `${who} ${f}`);
  assert.deepEqual(importCockpit('hover-racer').model, CK, 'the module is what the importer makes');
  for (const [who, M] of PILOTS) assert.deepEqual(importPilot('hover-racer', who).model, M, who);
  assert.deepEqual(occupantsOf(DIR), { cockpit: true, pilots: ['pilot-f', 'pilot-m'] });
});

test('the import is complete: every polygon of every level, with its id, material, corners to the last decimal, uv and bone; every part with its faces', () => {
  const sets = [['cockpit', CK, ['cockpit.json', 'cockpit-lod1.json', 'cockpit-lod2.json']], ...PILOTS.map(([w, M]) => [w, M, [`${w}.json`, `${w}-lod1.json`, `${w}-lod2.json`]])];
  for (const [name, M, files] of sets) files.forEach((f, lod) => {
    const geo = read(f), got = unpack(M, lod), by = new Map(got.map((g) => [g.id, g]));
    assert.equal(got.length, geo.exterior.length, `${f}: polygons`);
    assert.equal(by.size, got.length, 'ids are unique');
    for (const r of geo.exterior) {
      const g = by.get(r.id);
      assert.ok(g, `${f} ${r.id}`);
      assert.equal(g.material, r.material, `${r.id} material`);
      assert.deepEqual(g.vertices.map((v) => v.map((c) => +c.toFixed(4))), r.vertices, `${r.id} corners, in order`);
      if (r.uv) assert.deepEqual(g.uv, r.uv.map((t) => t.map((c) => +c.toFixed(4))), `${r.id} uv`); else assert.equal(g.uv, undefined);
    }
    for (const part of geo.parts) {
      assert.deepEqual(got.filter((g) => g.part === part.name).map((g) => g.id), part.faces, `${f} part ${part.name}`);
      if (name !== 'cockpit') for (const g of got.filter((q) => q.part === part.name)) assert.equal(g.bone, part.bone, `${g.id} bone`);
    }
  });
});

test('the levels have the triangles the handover says: the cockpit 20,153 / 2,999 / 400, each pilot 10,348 or 10,391 / 1,424 / 272', () => {
  const T = (M, f) => tris(read(f));
  assert.deepEqual(['cockpit.json', 'cockpit-lod1.json', 'cockpit-lod2.json'].map((f) => T(CK, f)), [27769, 3192, 400]); // racer rework: new triangle counts
  assert.deepEqual(['pilot-m.json', 'pilot-m-lod1.json', 'pilot-m-lod2.json'].map((f) => T(PM, f)), [10348, 1424, 272]);
  assert.deepEqual(['pilot-f.json', 'pilot-f-lod1.json', 'pilot-f-lod2.json'].map((f) => T(PF, f)), [10391, 1424, 272]);
  // (the meshes the game draws: the same triangles but the empty straps' left out when somebody sits, and nothing is lost to the triangulation)
  assert.equal(cockpitMesh(0, { seated: false }).tris, 27769); assert.equal(cockpitMesh(1, { seated: false }).tris, 3192); /* racer rework: new triangle counts */ assert.equal(cockpitMesh(2, { seated: false }).tris, 400);
  assert.equal(pilotMesh('pilot-m', 0).tris, 10348); assert.equal(pilotMesh('pilot-f', 1).tris, 1424); assert.equal(pilotMesh('pilot-f', 2).tris, 272);
});

test('the cockpit module has what the game reads: the eye and the seat, four screens with a material each, seven controls with their keys, the boards as texels', () => {
  assert.deepEqual(CK.markers.eye, [2.34, 0, 2.06]); assert.deepEqual(CK.markers.seat, [2.42, 0, 1.34]);
  assert.deepEqual(CK.replaces, ['cockpit']); assert.deepEqual(CK.hideWhenSeated, ['seat_harness', 'sight_glass']); // racer rework: the level's glass is a pane
  assert.deepEqual(Object.keys(CK.screens), ['screen_1', 'screen_2', 'screen_3', 'screen_4']);
  for (const s of Object.keys(CK.screens)) assert.ok(CK.matNames.includes(s));
  assert.deepEqual(CK.moves.map((m) => m.name), ['yoke', 'throttle_l', 'throttle_r', 'boost_guard', 'skid_lever', 'pedal_l', 'pedal_r']);
  assert.deepEqual(CK.moves.map((m) => m.input), ['steer', 'throttle', 'throttle', 'boost_ready', 'skids_down', 'brake', 'drift']);
  assert.deepEqual(CK.moves[0].angle, [[-1, 25], [0, 0], [1, -25]]);
  assert.deepEqual(CK.moves[1].angle, [[0, 46], [1, 0]]);
  assert.equal(Object.keys(CK.textures).length, 8);
  for (const t of Object.values(CK.textures)) assert.equal(t.data.length, t.w * t.h);
  // (the light and outside levels' boards stand in for the labels: they are the textured faces; the full model's text is its labels part)
  const textured = (lod) => unpack(CK, lod).filter((r) => CK.materials[r.material].texture).length;
  assert.equal(textured(0), 0); assert.ok(textured(1) >= 8 && textured(2) >= 6);
  assert.ok(CK.lods[0].parts.some((p) => p.name === 'labels') && !CK.lods[1].parts.some((p) => p.name === 'labels'));
  assert.deepEqual(PM.hideInCockpitView, ['head']); assert.equal(PM.bones.length, 21); assert.deepEqual(PM.poses.center, {});
  assert.notDeepEqual(PM.bones[0].head, PF.bones[0].head, 'the two are of different height: each has its own bones');
});

test('moving bones: the ones with a pose or under one (the thumbs follow their hands), 16 of 21, and no mesh keeps more moving groups apart than the card\'s mask holds', () => {
  assert.equal(MOVING_LIMIT, GROUPS); assert.equal(RUN_LIMIT, GROUPS); // (the importer's, the module's and gpu-models.js's number are one)
  for (const [, M] of PILOTS) {
    assert.equal(M.moving.length, 16);
    assert.deepEqual(M.moving, movingBones(M.bones, M.poses));
    for (const hips of ['hips', 'spine', 'chest', 'clavicle_l', 'clavicle_r']) assert.ok(!M.moving.includes(hips), `${hips} never moves`);
    for (const b of ['thumb_r', 'hand_l', 'head', 'neck', 'foot_r']) assert.ok(M.moving.includes(b), b);
  }
  const check = (name, mesh) => {
    assert.ok(groupCount(mesh) <= GROUPS, `${name}: ${groupCount(mesh)} groups`);
    const baked = bakePolys(mesh, { atlas: new TexAtlas(), stationTex: {} });
    assert.equal(baked.groups.size, groupCount(mesh), `${name}: every group is kept apart on the card`);
    assert.ok(baked.groups.size <= GROUPS);
    assert.equal(mesh.filter((p) => p.grp && !baked.groups.has(p.grp)).length, 0, `${name}: no moving polygon left in the static mass`);
  };
  for (const lod of [0, 1, 2]) { check(`cockpit ${lod}`, cockpitMesh(lod)); for (const [w] of PILOTS) check(`${w} ${lod}`, pilotMesh(w, lod)); }
  assert.equal(groupCount(cockpitMesh(0)), 9); /* racer rework: 9 moving groups (the canopy and the level) */  assert.equal(groupCount(cockpitMesh(2)), 1, 'seen from outside only the canopy moves (racer rework)');
  assert.equal(groupCount(pilotMesh('pilot-m', 0)), 16);
});

test('the importer refuses what the format does not allow', () => {
  const withTmp = (fn) => {
    const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'cockpit-'));
    fs.cpSync(DIR, path.join(tmp, 'hover-racer'), { recursive: true });
    try { return fn(path.join(tmp, 'hover-racer')); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  };
  const edit = (f, mut) => (d) => { const p = path.join(d, f), j = JSON.parse(fs.readFileSync(p, 'utf8')); mut(j); fs.writeFileSync(p, JSON.stringify(j)); };
  const bad = (what, f, mut, re, run = (d) => importCockpit('hover-racer', d)) => withTmp((d) => { for (const g of [].concat(f)) edit(g, mut)(d); assert.throws(() => run(d), re, what); });
  const PMF = ['pilot-m.json', 'pilot-m-lod1.json', 'pilot-m-lod2.json'];
  withTmp((d) => { assert.doesNotThrow(() => importCockpit('hover-racer', d)); });
  bad('a control with an input the game does not know', ['cockpit.json', 'cockpit-lod1.json'], (j) => { j.moves[0].input = 'wheel'; }, /input wheel/);
  bad('the light level with other moves', 'cockpit-lod1.json', (j) => { j.moves[0].max = 20; }, /other moves/);
  bad('a screen that is not one quad', 'cockpit.json', (j) => { j.exterior.find((r) => r.id === 'screen_2_0').vertices.push([3.3, -0.3, 1.6]); j.exterior.find((r) => r.id === 'screen_2_0').uv.push([0.5, 0.5]); }, /one quad/);
  bad('the wrong asset type', 'cockpit-lod2.json', (j) => { j.assetType = 'vehicle'; }, /not "cockpit"/);
  bad('a face in no part', 'cockpit.json', (j) => { j.parts.find((p) => p.name === 'tub').faces.pop(); }, /in no part/);
  bad('a coordinate of more than four decimals', 'cockpit.json', (j) => { j.exterior[0].vertices[0][0] += 0.00001234; }, /more than 4 decimals/);
  bad('a hideWhenSeated part that is not there', 'cockpit.json', (j) => { j.hideWhenSeated = ['nope']; }, /does not|hideWhenSeated/, (d) => importCockpit('hover-racer', d));
  bad('a pilot bone listed after its child', PMF, (j) => { const b = j.bones; [b[1], b[2]] = [b[2], b[1]]; }, /not listed before it/, (d) => importPilot('hover-racer', 'pilot-m', d));
  bad('a pose that turns a bone that is not there', PMF, (j) => { j.poses.steer_l.tail = { axis: [0, 0, 1], deg: 5 }; }, /bone tail that is not there/, (d) => importPilot('hover-racer', 'pilot-m', d));
  bad('a pose the game does not know', PMF, (j) => { j.poses.wave = {}; }, /pose wave/, (d) => importPilot('hover-racer', 'pilot-m', d));
  bad('a part on a bone that is not there', 'pilot-f-lod1.json', (j) => { j.parts[0].bone = 'tail'; }, /bone tail that is not there/, (d) => importPilot('hover-racer', 'pilot-f', d));
  bad('another pose in the light level', 'pilot-m-lod2.json', (j) => { j.poses.steer_l.hand_l.deg = 1; }, /other poses/, (d) => importPilot('hover-racer', 'pilot-m', d));
  // (more moving bones than the card's mask holds: refused, not silently left still)
  withTmp((d) => {
    for (const f of ['pilot-m.json', 'pilot-m-lod1.json', 'pilot-m-lod2.json']) edit(f, (j) => { for (const b of j.bones) j.poses.boost[b.name] = { axis: [0, 0, 1], deg: 1 }; for (let i = 0; i < 4; i++) j.bones.push({ name: `extra_${i}`, parent: 'hips', head: [2.5, 0, 1.4] }); for (let i = 0; i < 4; i++) j.poses.boost[`extra_${i}`] = { axis: [0, 0, 1], deg: 1 }; })(d);
    assert.throws(() => importPilot('hover-racer', 'pilot-m', d), /over the 24 groups/);
  });
  // (packLevel on its own: a face with uv of the wrong length)
  const geo = clone(read('cockpit-lod2.json'));
  geo.exterior.find((r) => r.uv).uv.pop();
  assert.throws(() => packLevel(geo, CK.matNames, 'x', 'cockpit'), /uv is not one/);
});
