// The flight's models on the graphics card (stage 4a of the GPU roadmap), as far as Node can see them: the meshes baked
// once and uploaded once by id and version, the instances the shader is handed (the eye in the model's frame, the light, the
// pose), the lighting constants the processor and the shader share, the depth rules, the card's projection against the
// raster's (right-handed: the pads' glyphs unmirrored), a picture at two sizes on a stand-in, and the override
// (render-post.js sceneOnCard) with a stand-in for the card: one that fails gives the processor's picture exactly, one that
// draws with the processor's own drawers gives it too. The card itself is tried in a browser (tools/gpu-parity.mjs models).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { modelShots } from '../dev/gpu-models-shots.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer, lampColor } from '../src/flight/render.js';
import { Raster } from '../src/walk/raster.js';
import { v3, STATION, PADS } from '../src/flight/world3d.js';
import { hand } from '../src/flight/craft.js';
import { stationMesh, skiffMesh, beetleMesh, npcMesh } from '../src/flight/models.js';
import { liftPolysInStation } from '../src/flight/bays.js'; // (drum2: the pads are lifts, models of their own)
import { setModelsMode } from '../src/models/index.js';
import { stationTextures } from '../src/flight/stationtex.js';
import { CLASSES } from '../src/flight/traffic.js';
import { hullOf } from '../src/ships/index.js';
import { FOCAL } from '../src/render/celestial.js';
import {
  LIGHT, KIND, TAG, MODE, FLAG, PT, IT, ROW, VERT, COST, TexAtlas, ModelStore, bakeDynamic, recordAt, instAt, packInstance, planScene, worthSending,
  stationInstance, modelInstance, posedParts, boxOf, clipOf, phasesOf, depthKey, drawsOver, trianglesOf, rockPolys, meshOf,
} from '../src/flight/gpu-models.js';
import { HEAD, MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { GpuModels, SAMPLERS, setGpuModelsForTest, gpuModels, warmModels, modelsBroken } from '../src/flight/gpu-models-draw.js';
import { GpuFrame } from '../src/render/gpu/frame.js';
import { shipModel } from '../src/render/hull3d.js';
import { beetleStance, wheelAngle } from '../src/flight/beetle-suspension.js';
import { skiffMesh as skiff, canisterMesh, markerMesh, shipTypeMesh, settlerMesh, baseMesh } from '../src/flight/models.js';
import { bastionMesh } from '../src/flight/bastion.js';
import { satelliteMesh } from '../src/flight/poi.js';
import { AERO_KINDS } from '../src/flight/aerostat.js';

const SHOTS = Object.fromEntries((await modelShots(data)).map((s) => [s.name, s]));
const M = { shipModel, stationMesh, skiffMesh: skiff, beetleMesh, npcMesh, baseMesh, bastionMesh, satelliteMesh, AERO_KINDS, settlerMesh, canisterMesh, markerMesh, shipTypeMesh };
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
const viewOf = (r) => ({ W: r.R.w, H: r.R.h, FOCAL: r.R.focal });
const planOf = (shot, s, store = new ModelStore(), t = shot.t) => {
  const r = new SpaceRenderer(); r.use(s);
  const o = shot.opts(t);
  const stations = o.scene.stations || (o.scene.station ? [o.scene.station] : []);
  return { plan: planScene(store, o, { view: viewOf(r), AF: null, stations, models: o.models || [], M, rockShapes: SpaceRenderer.shapes() }), o, r, store };
};

// ── 1. meshes: baked once, uploaded once by id and version ──
test('a mesh is baked once by its id; the same array again is the same bake, another array under the id moves its version on', () => {
  const S = new ModelStore(), a = skiffMesh(), b = skiffMesh();
  const e1 = S.mesh('skiff', a), e2 = S.mesh('skiff', b);
  assert.equal(e1, e2, 'the same array (the mesh builders cache theirs): the same bake');
  assert.equal(S.bakes, 1);
  assert.equal(e1.version, 1);
  const other = a.slice();
  const e3 = S.mesh('skiff', other);
  assert.equal(e3.version, 2, 'another array behind the same label: the next version');
  assert.equal(S.bakes, 2);
  assert.equal(S.mesh('skiff', other), e3);
  // its numbers: every triangle three vertices of VERT floats, every polygon a record of PT texels
  assert.equal(e1.verts.length, e1.nVerts * VERT);
  assert.equal(e1.nVerts, a.reduce((n, p) => n + (p.pts.length - 2) * 3, 0));
  assert.equal(e1.nPolys, a.length);
  assert.ok(e1.table.length >= e1.nPolys * PT * 4 && e1.table.length % (ROW * 4) === 0, 'the table is whole rows of the texture');
  // unique ids for arrays that share a label's kind (a built hull per fitting)
  assert.notEqual(S.uid(a), S.uid(other));
  assert.equal(S.uid(a), S.uid(a));
});

test('the cache is bounded: the least recently used mesh goes, and is named for the card to let go', () => {
  const S = new ModelStore(3), mk = (n) => [{ pts: [[0, 0, n], [1, 0, n], [0, 1, n]], n: null, c: [1, 2, 3], kind: 'ext' }];
  for (let i = 0; i < 3; i++) { S.frame(); S.mesh(`m${i}`, mk(i)); }
  S.frame(); S.mesh('m0', S.meshes.get('m0').src); // (m0 used again)
  S.frame(); S.mesh('m3', mk(3));
  assert.deepEqual(S.evicted, ['m1']);
  assert.ok(S.meshes.has('m0') && S.meshes.has('m3') && !S.meshes.has('m1'));
});

/** A stand-in for the card's WebGL2 context: it counts the buffers and textures made and the bytes sent. */
function fakeGl() {
  const log = { buffers: 0, textures: 0, vaos: 0, bufferData: 0, texSub: 0, deleted: 0 };
  const gl = new Proxy({ ARRAY_BUFFER: 1, STATIC_DRAW: 2, STREAM_DRAW: 3, FLOAT: 4, TEXTURE_2D: 5, RGBA32F: 6, RGBA: 7, NEAREST: 8, CLAMP_TO_EDGE: 9, TEXTURE_MIN_FILTER: 10, TEXTURE_MAG_FILTER: 11, TEXTURE_WRAP_S: 12, TEXTURE_WRAP_T: 13 }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createBuffer') return () => { log.buffers++; return {}; };
      if (k === 'createTexture') return () => { log.textures++; return {}; };
      if (k === 'createVertexArray') return () => { log.vaos++; return {}; };
      if (k === 'bufferData') return () => { log.bufferData++; };
      if (k === 'texSubImage2D') return () => { log.texSub++; };
      if (/^delete/.test(String(k))) return () => { log.deleted++; };
      return () => {};
    },
  });
  return { gl, log };
}
test('the card uploads a mesh once for its id and version: not again while it stands, once more when the version moves on', () => {
  const { gl, log } = fakeGl(), S = new ModelStore();
  const g = Object.create(GpuModels.prototype);
  Object.assign(g, { gl, meshes: new Map(), last: { uploads: 0 }, uploads: { meshes: 0, atlas: 0 } });
  const entry = S.mesh('skiff', skiffMesh());
  const m1 = g.meshOf(entry), m2 = g.meshOf(entry), m3 = g.meshOf(entry);
  assert.equal(m1, m2); assert.equal(m2, m3);
  assert.equal(g.uploads.meshes, 1, 'once');
  assert.deepEqual([log.buffers, log.vaos, log.textures, log.bufferData], [1, 1, 1, 1], 'a vertex buffer, a vertex array and a record texture, no more');
  const e2 = S.mesh('skiff', skiffMesh().slice());
  g.meshOf(e2);
  assert.equal(g.uploads.meshes, 2, 'the new version');
  assert.equal(log.deleted, 3, 'the old one let go: its array, its buffer, its texture');
  // a second instance of the same mesh costs the card nothing
  g.meshOf(e2);
  assert.equal(g.uploads.meshes, 2);
});

test('a frame uploads only instances: a second plan of the same scene bakes nothing and sends its instance table, not a mesh', () => {
  const store = new ModelStore(), shot = SHOTS.stationApproach;
  const a = planOf(shot, 1, store).plan, bakes = store.bakes;
  assert.ok(bakes >= 3, `the station's and the ships' meshes: ${bakes}`);
  const b = planOf(shot, 1, store, shot.t + 0.5).plan;
  assert.equal(store.bakes, bakes, 'nothing baked again');
  assert.equal(a.draws.map((d) => d.entry.id).join(), b.draws.map((d) => d.entry.id).join());
  assert.ok(b.inst.length === a.inst.length && b.inst.some((v, i) => v !== a.inst[i]), 'the instances moved');
  assert.ok(b.inst.byteLength <= 64 * 1024, `the instance table is small: ${b.inst.byteLength} bytes`);
});

test('rocks are instanced: one draw per shape, one instance per rock', () => {
  const { plan } = planOf(SHOTS.rockField, 1);
  const rockDraws = plan.draws.filter((d) => /^rock:/.test(d.entry.id));
  assert.ok(rockDraws.length >= 1 && rockDraws.length <= 6, `${rockDraws.length} shapes`);
  assert.ok(rockDraws.reduce((n, d) => n + d.count, 0) <= plan.nRocks, 'the rocks behind the eye are not drawn by anyone');
  assert.ok(plan.nRocks > 15 && Math.max(...rockDraws.map((d) => d.count)) > 3, 'many rocks of one shape in one draw');
  for (const d of rockDraws) assert.equal(d.entry.nPolys, 20, 'an icosahedron');
});

// ── 2. the atlas ──
test('the atlas: a texture once, a station texture\'s levels consecutive, wrap and size in the rectangle table; full says so', () => {
  const A = new TexAtlas(64), t = (w, h, wrap) => ({ w, h, data: new Uint32Array(w * h), wrap });
  const a = t(16, 16, true), b = t(8, 8, false);
  assert.equal(A.add(a), 0); assert.equal(A.add(b), 1); assert.equal(A.add(a), 0, 'the same texture, the same place');
  const set = [t(32, 32, true), t(16, 16, true), t(8, 8, true)];
  const first = A.addSet(set);
  assert.equal(first, 2); assert.equal(A.addSet(set), 2);
  assert.equal(A.entries[first + 1].tex, set[1], 'level n is first + n');
  const r = A.rects();
  assert.deepEqual([...r.slice(0, 5)], [0, 0, 16, 16, 1]);
  assert.deepEqual([...r.slice(8, 13)], [16, 0, 8, 8, 0]);
  assert.equal(A.pending.length, 5);
  for (let i = 0; i < 10; i++) A.add(t(32, 32, true));
  assert.equal(A.full, true);
  assert.equal(A.add(t(32, 32, true)), -1);
  // (the real ones: every station texture's levels fit and are found by name)
  const S = new ModelStore(), TX = stationTextures(), e = S.mesh('station:drum', stationMesh('drum'));
  const used = new Set();
  for (let i = 0; i < e.nPolys; i++) { const o = recordAt(i), tex = e.table[o + 7 * 4]; if (tex >= 0 && e.table[o + 7 * 4 + 1] > 0) used.add(`${tex}:${e.table[o + 7 * 4 + 1]}`); }
  assert.ok(used.size >= 5 && used.size <= Object.keys(TX).length, `the station's textures, each by its first level and its count: ${used.size}`);
  assert.equal(S.atlas.full, false);
});

// ── 3. the records: what the shader reads is the mesh's ──
test('a poly record carries the polygon\'s normal, point, color, kind, tag and flags; its vertices carry the polygon\'s number', () => {
  const S = new ModelStore(), mesh = stationMesh('drum'), e = S.mesh('st', mesh);
  const at = (i, k) => e.table.slice(recordAt(i) + k * 4, recordAt(i) + k * 4 + 4);
  for (const i of [0, 7, 900, 1380, 2055, mesh.length - 1]) {
    const p = mesh[i], n = at(i, 0), cull = at(i, 1), col = at(i, 2), flags = at(i, 6)[3];
    assert.deepEqual([...n].map((x) => +x.toFixed(5)), [...(p.n || [0, 0, 1]), p.n ? 1 : 0].map((x) => +Math.fround(x).toFixed(5)), `poly ${i} normal`);
    assert.deepEqual([...cull.slice(0, 3)], p.pts[0].map(Math.fround), `poly ${i} cull point`);
    assert.equal(cull[3], p.kind in KIND ? KIND[p.kind] : KIND.other);
    assert.deepEqual([...col.slice(0, 3)], p.c.map(Math.fround));
    assert.equal(col[3], TAG[p.tag] || 0);
    assert.equal(!!(flags & FLAG.CULL), !!p.n); assert.equal(!!(flags & FLAG.INNER), !!p.inner); assert.equal(!!(flags & FLAG.BOTH), !!p.both); assert.equal(!!(flags & FLAG.EXTRA), !!p.extra);
  }
  // every vertex names the polygon it's of, and the polygon's points are its own
  for (let v = 0; v < e.nVerts; v += 977) {
    const poly = e.verts[v * VERT + 5], p = mesh[poly];
    assert.ok(poly >= 0 && poly < mesh.length);
    const q = [e.verts[v * VERT], e.verts[v * VERT + 1], e.verts[v * VERT + 2]];
    assert.ok(p.pts.some((x) => x.every((c, k) => Math.fround(c) === q[k])), `vertex ${v} is a point of polygon ${poly}`);
  }
  // a texel origin the shader adds back: the polygon's first corner's texel
  const tp = mesh.findIndex((p) => p.uvs), o = recordAt(tp) + 8 * 4;
  assert.deepEqual([e.table[o + 2], e.table[o + 3]], mesh[tp].uvs[0].map(Math.fround));
});

test('the survey ship\'s triangles and a rock\'s faces are polygons of a mesh too; a rock\'s face is turned outward', () => {
  const S = new ModelStore(), M0 = shipModel();
  if (M0) {
    const e = S.mesh('ship', M0, 'ship');
    assert.equal(e.nPolys, M0.tris.length);
    const gear = M0.tris.findIndex((t) => t.kind === 'gear');
    if (gear >= 0) assert.ok(e.table[recordAt(gear) + 6 * 4 + 3] & FLAG.GEAR, 'the gear is flagged');
  }
  const shape = SpaceRenderer.shapes()[0], polys = rockPolys(shape);
  assert.equal(polys.length, 20);
  for (const p of polys) assert.ok(p.n[0] * p.pts[0][0] + p.n[1] * p.pts[0][1] + p.n[2] * p.pts[0][2] > 0, 'outward from the middle');
});

// ── 4. the instance ──
/** The shader's fetch of a field, in JS: the instance table's texel k of instance i. */
const fetchInst = (tab, i, k) => { const o = instAt(i) + k * 4; return [...tab.slice(o, o + 4)]; };
test('an instance is IT texels: the eye in the model\'s frame, its axes, the light, the lamps\' numbers; instAt lays them in rows', () => {
  const { plan, o } = planOf(SHOTS.dogfight, 1);
  const I = modelInstance(o.models[1], o, { AF: null });
  const tab = new Float32Array(IT * 4 * 3);
  packInstance(I, tab, 0);
  assert.deepEqual(fetchInst(tab, 0, 0).slice(0, 3), I.q.map(Math.fround));
  assert.equal(fetchInst(tab, 0, 0)[3], 1, 'scale 1 for a model');
  assert.deepEqual(fetchInst(tab, 0, 1).slice(0, 3), I.rows[0].map(Math.fround));
  assert.equal(fetchInst(tab, 0, 1)[3], MODE.model);
  assert.deepEqual(fetchInst(tab, 0, 3).slice(0, 3), I.rows[2].map(Math.fround));
  assert.deepEqual(fetchInst(tab, 0, 4), [...I.L, I.sun].map(Math.fround));
  assert.equal(fetchInst(tab, 0, 6)[2], Math.fround(I.thrust));
  assert.equal(fetchInst(tab, 0, 7)[0], Math.fround(I.dm));
  assert.equal(instAt(0), 0);
  assert.equal(instAt(1), IT * 4, 'the next instance is IT texels on');
  const per = Math.floor(ROW / IT);
  assert.equal(instAt(per), ROW * 4, 'a full row, then the next');
  // the plan's own table has every instance where instAt says
  assert.equal(plan.inst.length % (ROW * 4), 0);
  assert.ok(plan.draws.every((d) => d.first >= 0 && d.first + d.count <= plan.n));
});

test('the instance\'s axes are the eye\'s: right-handed (r = f x u), the view\'s rows the camera\'s in the model\'s frame', () => {
  const shot = SHOTS.dogfight, o = shot.opts(shot.t), m = o.models[0], I = modelInstance(m, o, { AF: null });
  assert.equal(hand(o.cam), -1, 'the camera is right-handed');
  const loc = (v) => [v3.dot(v, m.f), v3.dot(v, m.r), v3.dot(v, m.u)];
  assert.deepEqual(I.rows, [loc(o.cam.r), loc(o.cam.u), loc(o.cam.f)]);
  // a model's frame is orthonormal, so the rows are
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(v3.dot(I.rows[i], I.rows[j]) - (i === j ? 1 : 0)) < 1e-9);
});

test('what the processor draws as ever is not the card\'s: creatures, specks, a point of light too far to be a shape, a settler far away', () => {
  const shot = SHOTS.dogfight, o = shot.opts(shot.t), at = (m) => modelInstance({ ...o.models[0], ...m }, o, { AF: null });
  assert.ok(at({}));
  assert.equal(at({ mesh: 'fauna' }), null); assert.equal(at({ mesh: 'speck' }), null);
  assert.equal(at({ p: v3.add(o.cam.p, v3.mul(o.cam.f, 50)) }), null, 'past 40 km, a point of light');
  assert.equal(at({ mesh: 'settler', p: v3.add(o.cam.p, v3.mul(o.cam.f, 2)) }), null, 'a settler past 1.5 km');
  assert.equal(stationInstance({ ...o.scene.station || { id: 's', type: 'drum', c: v3.add(o.cam.p, [200, 0, 0]), axis: [1, 0, 0], spin: 0, rate: 0 } }, o), null, 'a station past 90 km is a speck');
});

test('the defaults of the light are the processor\'s: space 0.14, the hangar 0.42, a derelict\'s sun 0.15; a model may say its own', () => {
  const shot = SHOTS.dogfight, o = shot.opts(shot.t), m = o.models[0];
  const I = (x) => modelInstance({ ...m, ...x }, o, { AF: null });
  assert.equal(I({}).amb, LIGHT.ambSpace); assert.equal(I({}).sun, 1);
  assert.equal(I({ fr: { kind: 'station' } }).amb, LIGHT.ambHangar);
  assert.equal(I({ dark: true }).sun, LIGHT.sunDark); assert.equal(I({ dark: true }).dark, 1);
  assert.equal(I({ amb: 0.3, sun: 0.6 }).amb, 0.3); assert.equal(I({ amb: 0.3, sun: 0.6 }).sun, 0.6);
  assert.equal(I({ gearDown: true }).gear, 1); assert.equal(I({ gearDown: false, pose: { gear: true } }).gear, 0, 'gearDown first');
  assert.equal(I({ pose: { gear: true }, gearDown: undefined }).gear, 1);
  assert.equal(I({ fr: { kind: 'station' }, gearDown: undefined, pose: undefined }).gear, 1, 'down in a station');
  assert.equal(I({ lights: false }).lights, 0);
  assert.equal(I({ pad: 7 }).pad, 7); assert.equal(I({ pad: undefined }).pad, -1);
  assert.deepEqual(I({ amb: 0.2 }).U, I({ amb: 0.2 }).L, 'no overhead light but in a giant\'s air');
});

// ── 5. the lighting constants ──
test('the shader\'s constants are the processor\'s: one set (LIGHT, KIND, TAG, MODE, FLAG), written into the shader\'s text from it', () => {
  const defs = new Map(HEAD.split('\n').map((l) => l.match(/^#define (\S+) (.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const num = (k) => Number(defs.get(k));
  assert.equal(num('L_SUN_DARK'), LIGHT.sunDark); assert.equal(num('L_DARK_HULL'), LIGHT.darkHull); assert.equal(num('L_CLOSE'), LIGHT.closeM);
  assert.equal(num('L_ST_FRONT'), LIGHT.stationFront); assert.equal(num('L_ST_SIDE'), LIGHT.stationSide); assert.equal(num('L_ST_FLOOD'), LIGHT.stationFlood); assert.equal(num('L_ST_GLASS'), LIGHT.stationGlass);
  assert.equal(num('L_HG_WALL'), LIGHT.hangarWall); assert.equal(num('L_HG_FLOOR'), LIGHT.hangarFloor); assert.equal(num('L_HG_NX'), LIGHT.hangarWallNx);
  assert.equal(num('L_ROCK_AMB'), LIGHT.rockAmb); assert.equal(num('L_ROCK_LIT'), LIGHT.rockLit); assert.equal(num('L_TEX_MAX'), LIGHT.texMax);
  assert.equal(num('ST_HALF_L'), STATION.L / 2);
  for (const [k, v] of Object.entries(KIND)) assert.equal(num(`KIND_${k.toUpperCase()}`), v);
  for (const [k, v] of Object.entries(TAG)) assert.equal(num(`TAG_${k.toUpperCase()}`), v);
  for (const [k, v] of Object.entries(FLAG)) assert.equal(num(`F_${k}`), v);
  for (const [k, v] of Object.entries(MODE)) assert.equal(num(`MODE_${k.toUpperCase()}`), v);
  assert.equal(num('PT'), PT); assert.equal(num('IT'), IT); assert.equal(num('ROW'), ROW);
  assert.match(defs.get('C_PAD_ON'), /vec3\(90\.0, 210\.0, 255\.0\)/);
  // (the shader uses the names, not the numbers: no kind or tag compared with a bare digit)
  assert.ok(!/kind == \d|tag == \d/.test(MODELS_VS));
});

test('render.js takes its light from the same set: no stale literal of the shared numbers in model(), station() or rocks()', () => {
  const src = fs.readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8');
  const body = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
  const model = body('  model(m, o) {', '  faunaGlow(');
  for (const k of ['sunDark', 'ambHangar', 'ambSpace', 'closeM', 'darkHull', 'glassBase', 'glassSun', 'derelictBeacon', 'windowC', 'padOn', 'padLight']) assert.ok(model.includes(`LIGHT.${k}`), `model() uses LIGHT.${k}`);
  assert.ok(!/m\.dark \? 0\.15|\? 0\.42 : 0\.14|dm < 450|k \*= 0\.4/.test(model), 'no stale literal');
  const station = body('  station(o, st', '  // ───────── the craft');
  for (const k of ['stationFront', 'stationSide', 'stationFlood', 'stationGlass', 'hangarWall', 'hangarFloor', 'hangarWallNx', 'texMax']) assert.ok(station.includes(`LIGHT.${k}`), `station() uses LIGHT.${k}`);
  const rocks = body('  rocks(o) {', '  // ───────── the ship\'s lights');
  assert.ok(rocks.includes('LIGHT.rockAmb') && rocks.includes('LIGHT.rockLit'));
  assert.ok(src.includes('LIGHT.padLight : LIGHT.padDim'), 'lampColor too');
  // and what they say is what the processor drew before
  assert.deepEqual([LIGHT.sunDark, LIGHT.ambSpace, LIGHT.ambHangar, LIGHT.closeM, LIGHT.darkHull], [0.15, 0.14, 0.42, 450, 0.4]);
  assert.deepEqual([LIGHT.stationFront, LIGHT.stationSide, LIGHT.stationFlood, LIGHT.stationGlass, LIGHT.hangarWall, LIGHT.hangarFloor], [0.34, 0.14, 0.8, 0.6, 0.82, 1.05]);
  assert.deepEqual(lampColor({ tag: 'padlight', pad: 3, i: 0, c: [1, 2, 3] }, 0, 3), LIGHT.padLight, 'a lit pad light at t = 0');
});

test('the clock\'s phases, in float64: the sines\' angles and the chase lights\' moduli of a late t', () => {
  const t = 123456.789, P = phasesOf(t);
  assert.ok(Math.abs(Math.sin(P.ph[3]) - Math.sin(t * 2.2)) < 1e-9, 'the beacon\'s sine');
  assert.ok(Math.abs(Math.sin(P.ph[6]) - Math.sin(t * 4)) < 1e-9, 'the slot lights\'');
  assert.ok(Math.abs(P.mod[0] - ((t * 6) % 10)) < 1e-9 && Math.abs(P.mod[2] - ((t * 8) % 16)) < 1e-9);
  assert.ok(P.t >= 0 && P.t < 4096);
});

// ── 6. depth ──
test('the depth rules: strictly more 1/z than the picture\'s wins, at a tie the first drawn stays (the raster\'s, and the card\'s depth test); the card\'s depth key is monotone', () => {
  assert.equal(drawsOver(0.5, 0.25), true); assert.equal(drawsOver(0.25, 0.25), false); assert.equal(drawsOver(0.2, 0.25), false); assert.equal(drawsOver(1e-9, 0), true, 'anything over the empty sky (0)');
  // the raster does exactly this
  const R = new Raster(8, 8, 8);
  R.beginBasis([0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
  const quad = (z, c) => R.poly([[-1, -1, z], [1, -1, z], [1, 1, z], [-1, 1, z]], null, { color: c });
  quad(4, 0xff0000ff); quad(4, 0xff00ff00); // the second ties
  assert.equal(R.color[4 * 8 + 4], 0xff0000ff, 'a tie: the first stays');
  quad(2, 0xffff0000); assert.equal(R.color[4 * 8 + 4], 0xffff0000, 'nearer wins');
  quad(8, 0xff123456); assert.equal(R.color[4 * 8 + 4], 0xffff0000, 'farther loses');
  assert.ok(Math.abs(R.depth[4 * 8 + 4] - 0.5) < 1e-6);
  // the hardware depth key: strictly monotone over the raster's whole range, in float32
  let prev = -1;
  for (let e = -12; e <= 1.4; e += 0.01) { const k = Math.fround(depthKey(Math.fround(10 ** e))); assert.ok(k > prev, `1e${e.toFixed(2)}`); prev = k; }
  assert.ok(depthKey(20) < 1 && depthKey(1e-12) > 0);
  // the shader's tests are these (and the pass draws with depth func GREATER over a depth buffer cleared to 0)
  assert.match(MODELS_FS, /if \(iz <= baseIz\(ivec2\(gl_FragCoord\.xy\)\)\) discard;/);
  assert.match(MODELS_FS, /gl_FragDepth = iz \/ \(1\.0 \+ iz\);/);
  const draw = fs.readFileSync(new URL('../src/flight/gpu-models-draw.js', import.meta.url), 'utf8');
  assert.match(draw, /depthFunc\(gl\.GREATER\)/);
  assert.match(fs.readFileSync(new URL('../src/render/gpu/frame.js', import.meta.url), 'utf8'), /clearDepth\(0\)/);
});

test('the pass is one: every instance in the plan, one box over the picture, one upload and one readback by the frame\'s own counts', () => {
  const { plan } = planOf(SHOTS.stationApproach, 1);
  assert.ok(plan.n >= 4 && plan.draws.length >= 2, `${plan.n} instances in ${plan.draws.length} draws`);
  assert.ok(plan.box[0] >= 0 && plan.box[2] <= 319 && plan.box[1] >= 0 && plan.box[3] <= 179);
  // the frame: upload once (where the processor holds the newest), the pass, download once; counts say so
  const calls = [];
  const gl = new Proxy({ NO_ERROR: 0, RGBA8: 1, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3 }, {
    get(t, k) { if (k in t) return t[k]; if (k === 'checkFramebufferStatus') return () => 5; if (k === 'getError') return () => 0; if (k === 'isContextLost') return () => false; return (...a) => { calls.push(String(k)); return {}; }; },
  });
  const F = new GpuFrame(gl), R = new Raster(320, 180, FOCAL);
  F.size(320, 180);
  assert.equal(F.upload(R, plan.box), true);
  F.begin(plan.box); F.commit();
  assert.equal(F.toCpu(R, plan.box), true); // (stage 5: download became toCpu)
  assert.deepEqual([F.counts.uploads, F.counts.readbacks, F.counts.passes], [1, 1, 1]);
  assert.equal(calls.filter((c) => c === 'readPixels').length, 2, 'the colors and the depths: two reads, one trip');
  // a pass that follows another with the card holding the newest sends nothing up
  F.where = 'gpu';
  assert.equal(F.upload(R, plan.box), false);
  assert.equal(F.counts.uploads, 1);
  F.resetCounts();
  assert.deepEqual(Object.values(F.counts), [0, 0, 0, 0, 0, 0]); // (stage 5: a sixth count, captures)
});

// ── 7. the card's projection ──
test('the card\'s projection is the raster\'s, right-handed: a point to the eye\'s right lands right of the middle, and every point of the station lands where Raster.project puts it', () => {
  const shot = SHOTS.hangar, o = shot.opts(shot.t), st = o.scene.station, I = stationInstance(st, o);
  const r = new SpaceRenderer(); r.use(1);
  const view = viewOf(r), R = new Raster(view.W, view.H, view.FOCAL);
  // the raster looks from the eye, in the station's frame, with the camera's axes there
  R.look(I.q, I.rows[2], I.rows[0], I.rows[1]);
  const mesh = stationMesh(st.type);
  let n = 0;
  for (let i = 0; i < mesh.length; i += 3) for (const p of mesh[i].pts) {
    const a = clipOf(I, p, view), b = R.project(p);
    if (!b) { assert.ok(a.v[2] < 0.05 + 1e-9, 'behind the eye: both say so'); continue; }
    assert.ok(Math.abs(a.win[0] - b.x) < 1e-6 * Math.max(1, Math.abs(b.x)) + 1e-6 && Math.abs(a.win[1] - b.y) < 1e-6 * Math.max(1, Math.abs(b.y)) + 1e-6, `point ${i}: ${a.win} against ${b.x},${b.y}`);
    assert.ok(Math.abs(a.iz - 1 / b.z) < 1e-12 * (1 + a.iz));
    n++;
  }
  assert.ok(n > 1000);
  // right is right: the eye's own right-hand axis, a meter along it from the origin of a model frame
  const J = { q: [-10, 0, 0], rows: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], sc: 1 }; // (an eye 10 m behind the origin looking along +x, right = +y, up = +z)
  assert.ok(clipOf(J, [0, 1, 0], view).win[0] > view.W / 2, 'to the right');
  assert.ok(clipOf(J, [0, 0, 1], view).win[1] < view.H / 2, 'up is up the picture (smaller y)');
  assert.ok(clipOf(J, [0, 0, 0], view).win[0] === view.W / 2);
});

test('the hangar\'s pad glyphs are unmirrored on the card: the same winding as the raster\'s, glyph by glyph', () => {
  const shot = SHOTS.hangar, o = shot.opts(shot.t), st = o.scene.station, I = stationInstance(st, o);
  const view = { W: 320, H: 180, FOCAL };
  const mesh = PADS.flatMap((pad) => liftPolysInStation(pad)), R = new Raster(320, 180, FOCAL); // (drum2: the glyphs are on the pads' lifts, no longer in the station's mesh)
  R.look(I.q, I.rows[2], I.rows[0], I.rows[1]);
  const area = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
  let glyphs = 0, seen = 0;
  for (const p of mesh) {
    if (p.kind !== 'int' || p.tex || p.tag || p.pts.length !== 4 || !p.n || p.c[0] < 220) continue; // (a glyph's cell: pale, plain, a quad)
    glyphs++;
    const A = p.pts.map((q) => clipOf(I, q, view)), B = p.pts.map((q) => R.project(q));
    if (A.some((a) => !a.win) || B.some((b) => !b)) continue;
    seen++;
    assert.equal(Math.sign(area(A.map((a) => a.win))), Math.sign(area(B.map((b) => [b.x, b.y]))), 'the winding is the raster\'s');
  }
  assert.ok(glyphs > 100 && seen > 20, `${glyphs} cells, ${seen} in front of the eye`);
  // and the label as the pad paints it reads left to right to a pilot flying in: cell columns run +y, which is to the eye's right looking along the pad's axis toward its back wall (the card's and the raster's right alike)
});

// ── 8. resolution ──
test('nothing is the picture\'s size: the shader and the code know no 320 or 180, and the same scene at two sizes makes the same plan', () => {
  setModelsMode('classic'); // (the built drum's LOD follows the picture's pixels by design, drum2: this is about the hand-coded one; restored at the end)
  for (const f of ['../src/flight/gpu-models.js', '../src/flight/gpu-models-glsl.js', '../src/flight/gpu-models-draw.js', '../src/render/gpu/frame.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/\b(320|180|640|360)\b/.test(src), `${f}: no literal picture size`);
  }
  assert.match(MODELS_VS, /uniform vec4 uView;/);
  for (const name of ['stationApproach', 'dogfight', 'rockField']) {
    const a = planOf(SHOTS[name], 1), b = planOf(SHOTS[name], 2);
    assert.equal(a.r.R.w, 320); assert.equal(b.r.R.w, 640);
    if (name === 'rockField') {
      // (a rock is a shape from 1.2 pixels across, so at 2x more of them are: as the processor has it; the rest is the same)
      assert.ok(b.plan.nRocks >= a.plan.nRocks);
      assert.deepEqual(a.plan.draws.filter((d) => !/^rock:/.test(d.entry.id)).map((d) => [d.entry.id, d.count]), b.plan.draws.filter((d) => !/^rock:/.test(d.entry.id)).map((d) => [d.entry.id, d.count]));
    } else {
      assert.equal(a.plan.n, b.plan.n, `${name}: the same instances`);
      assert.equal(a.plan.polys, b.plan.polys);
      assert.deepEqual(a.plan.draws.map((d) => [d.entry.id, d.count]), b.plan.draws.map((d) => [d.entry.id, d.count]));
      assert.deepEqual(a.plan.inst, b.plan.inst, 'the instance table does not depend on the size either');
    }
    assert.deepEqual([b.plan.view.W, b.plan.view.H], [2 * a.plan.view.W, 2 * a.plan.view.H]);
    assert.ok(Math.abs(b.plan.view.FOCAL - 2 * a.plan.view.FOCAL) < 1e-9);
    // the box follows the picture: its share of it is the same to a pixel at each size
    const share = (p) => [(p.box[2] - p.box[0] + 1) / p.view.W, (p.box[3] - p.box[1] + 1) / p.view.H];
    assert.ok(Math.abs(share(a.plan)[0] - share(b.plan)[0]) < 0.03 && Math.abs(share(a.plan)[1] - share(b.plan)[1]) < 0.03, `${name}: ${share(a.plan)} against ${share(b.plan)}`);
  }
  // the projection: a point lands at twice the pixel when the picture and its focal length are doubled
  const { plan, o } = planOf(SHOTS.dogfight, 1);
  const I = modelInstance(o.models[0], o, { AF: null }), p = [3, 1, 0.5];
  const v1 = { W: 320, H: 180, FOCAL }, v2 = { W: 640, H: 360, FOCAL: 2 * FOCAL };
  const a = clipOf(I, p, v1), b = clipOf(I, p, v2);
  assert.ok(Math.abs(b.win[0] - 2 * a.win[0]) < 1e-9 && Math.abs(b.win[1] - 2 * a.win[1]) < 1e-9);
  assert.ok(plan.box);
  setModelsMode(null);
});

test('textures are read by the texel (nearest, the look) with a switch for bilinear; neither is tied to a size', () => {
  assert.match(MODELS_FS, /uniform float uFilter;/);
  assert.match(MODELS_FS, /else tx = texel\(e, ivec2\(uvT\)\)/);
  assert.match(MODELS_FS, /if \(uFilter > 0\.5\)/);
  assert.equal(GpuModels.prototype.hasOwnProperty('filtered'), false, 'an instance property, off by default');
  const g = Object.create(GpuModels.prototype);
  assert.equal(g.filtered, undefined);
});

// ── 9. the shader's text ──
test('the shaders: GLSL ES 3.00, balanced, the samplers the draw code binds, a flat color a polygon and the raster\'s depth out', () => {
  for (const [name, src] of [['vs', MODELS_VS], ['fs', MODELS_FS]]) {
    assert.ok(src.startsWith('#version 300 es\n'), name);
    assert.ok(/precision highp float;/.test(src) && /precision highp int;/.test(src));
    for (const [o, c] of [['(', ')'], ['{', '}'], ['[', ']']]) assert.equal(src.split(o).length, src.split(c).length, `${name}: ${o}${c} balanced`);
  }
  for (const name of Object.keys(SAMPLERS)) assert.ok(MODELS_VS.includes(`uniform sampler2D ${name};`) || MODELS_FS.includes(`uniform sampler2D ${name};`) || MODELS_FS.includes(`uniform highp usampler2D ${name};`), name); // (edited: the index atlas uIdx is an unsigned integer sampler, docs/engine/memory.md)
  assert.deepEqual(Object.values(SAMPLERS).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 13, 14]); // (edited a third time, merging the sky light (units 9, 10) and the ring rocks (11, 12): the index atlas and its palettes moved to 13 and 14) (edited again: 9 and 10, the index atlas and its palettes, docs/engine/memory.md; sorted as numbers) (edited: 8 added, the aft feed's picture now read by the models' shader, feed-tiles.js) (5 and 6: the posed creatures' corner table and skin blocks, gpu-skin.js; 7: the Beetle's parts' poses, F_XF: docs/perf/rover-drive/)
  assert.match(MODELS_VS, /flat out vec4 vCol;/); assert.match(MODELS_FS, /layout\(location = 1\) out vec4 oZ;/);
  assert.match(MODELS_VS, /gl_Position = vec4\(v\.x \* 2\.0 \* uView\.z \/ uView\.x, -v\.y \* 2\.0 \* uView\.z \/ uView\.y, v\.z - 2\.0 \* NEAR, v\.z\);/);
  // the draw code declares every uniform it sets
  const draw = fs.readFileSync(new URL('../src/flight/gpu-models-draw.js', import.meta.url), 'utf8');
  for (const m of draw.match(/'u[A-Z][A-Za-z]+'/g)) assert.ok(MODELS_VS.includes(m.slice(1, -1)) || MODELS_FS.includes(m.slice(1, -1)), `${m} is in a shader`);
});

// ── 10. moving parts ──
test('the rover\'s wheels are posed by the shader (their middle and steering in the record, the roll and steer in the instance); a built hull\'s groups are posed here: left out of the static draw by a mask, brought in posed', () => {
  const S = new ModelStore(), rover = beetleMesh(), er = S.mesh('rover', rover);
  assert.equal(er.groups.size, 0, 'no group: a wheel is rigid about its own middle');
  assert.deepEqual(posedParts(er, { mesh: 'rover', wheelRoll: 0.9, wheelSteer: 0.35 }), { excl: 0, polys: [] });
  const wheels = rover.map((p, i) => [p, i]).filter(([p]) => p.wheel);
  assert.ok(wheels.length >= 1800);
  for (const [p, i] of [wheels[0], wheels[700], wheels[wheels.length - 1]]) {
    const o = recordAt(i), at = (k) => [...er.table.slice(o + k * 4, o + k * 4 + 4)];
    assert.ok(at(6)[3] & FLAG.WHEEL);
    assert.deepEqual(at(9).slice(0, 3), p.wheel.center.map(Math.fround));
    assert.equal(at(9)[3], p.wheel.dx != null ? 2 : p.wheel.steer ? 1 : 0);
    assert.deepEqual(at(10), [p.wheel.dx ?? 0, p.wheel.side || 0, p.wheel.halfTrack ?? beetleStance.halfTrack, p.wheel.L ?? beetleStance.axles[2] - beetleStance.axles[1]].map(Math.fround));
  }
  // the instance carries the roll and the steer
  const o0 = SHOTS.rover.opts(12.5), I = modelInstance(o0.models[0], o0, { AF: null }), tab = new Float32Array(IT * 4);
  packInstance(I, tab, 0);
  assert.deepEqual(fetchInst(tab, 0, 11).slice(0, 2), [Math.fround(0.9), Math.fround(0.35)]);
  // the shader's steering is wheelAngle's (a port, the same expression)
  assert.match(MODELS_VS, /float k = tan\(front\) \/ L;\s+return atan\(\(dx \* k\) \/ \(1\.0 - side \* halfTrack \* k\)\);/);
  assert.equal(wheelAngle(0, 1, 1), 0);
  const lw = CLASSES.find((c) => c.id === 'latchwing'), mesh = npcMesh(lw), el = S.mesh('lw', mesh);
  assert.ok(hullOf('latchwing') && el.groups.size >= 1);
  assert.deepEqual(posedParts(el, { mesh: 'npc', cls: lw, pose: { gear: true } }), { excl: 0, polys: [] }, 'gear down is its rest');
  const up = posedParts(el, { mesh: 'npc', cls: lw, pose: { gear: false, scoop: true, vector: 0.4 } });
  assert.ok(up.excl !== 0 && up.polys.length > 0, 'gear up, scoop out, drives swiveled: groups posed');
  const dyn = bakeDynamic(up.polys.map((p) => ({ p, slot: 3 })), S.env);
  assert.equal(dyn.nPolys, up.polys.length);
  assert.ok(dyn.verts.length === dyn.nVerts * VERT && dyn.verts[6] === 3, 'a posed polygon\'s vertices name its instance');
});

// ── 11. the override, with a stand-in card ──
/** The scene drawn as the processor would, for a stand-in card that "draws exactly as the processor does". */
function cpuCard(g, count) {
  return {
    cost: COST.always,
    drawScene(R, plan, o) {
      count();
      assert.equal(R, g.R);
      for (const st of o.scene.stations || []) if (stationInstance(st, o)) g.station(o, st);
      for (const m of plan.on) g.model(m, o);
      if (plan.nRocks) g.rocks(o);
      return true;
    },
  };
}
function bothWays(name, stand, opts = {}) {
  const shot = SHOTS[name], out = [];
  try {
    for (const s of [1, 2]) {
      const o = shot.opts(shot.t);
      const sw = new GraphicsRenderer();
      sw.render(null, { ...o, ...opts, post: { ...POST, gpu: false } }, s);
      const g = new GraphicsRenderer();
      setGpuModelsForTest(stand(g));
      g.render(null, { ...shot.opts(shot.t), ...opts, post: POST }, s);
      assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), `${name} ${s}x: the picture`);
      assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), `${name} ${s}x: the depth`);
      out.push({ g, sw });
    }
  } finally { setGpuModelsForTest(undefined); }
  return out;
}
test('a card that fails every scene: the processor draws it the same frame, the same picture and depth as SOFTWARE', () => {
  let calls = 0;
  for (const name of ['stationApproach', 'dogfight', 'rockField', 'hangar']) {
    const r = bothWays(name, () => ({ cost: COST.always, drawScene() { calls++; return false; } }));
    for (const { g } of r) { assert.equal(g.stats.gpuModels, null, 'no card time'); assert.equal(g.stats.gpuScene.ok, false); assert.equal(g.rocksDone, false); }
  }
  assert.ok(calls >= 8, `scenes handed to the card: ${calls}`);
});

test('a card that draws with the processor\'s own drawers: the same picture and depth (the stations, ships and rocks the plan names, the rest drawn after as ever)', () => {
  let scenes = 0;
  for (const name of ['stationApproach', 'dogfight', 'hangar', 'rover']) {
    const r = bothWays(name, (g) => cpuCard(g, () => scenes++));
    for (const { g } of r) { assert.equal(g.stats.gpuScene.ok, true); assert.ok(g.stats.gpuScene.instances >= 1); assert.ok(g.stats.gpuModels != null); }
  }
  assert.ok(scenes >= 8);
});

test('rocks: on the card the shapes, the specks left to the processor (rocksDone); a card that fails leaves them all to it', () => {
  // (no ship among them: a burn's plume is added after the models, and the processor draws rocks after it: the card's one pass puts the rocks before it)
  const opts = (name) => ({ ...SHOTS[name].opts(SHOTS[name].t), models: [] });
  const run = (stand, post) => { const g = new GraphicsRenderer(); setGpuModelsForTest(stand ? stand(g) : undefined); try { g.render(null, { ...opts('rockField'), post }, 1); } finally { setGpuModelsForTest(undefined); } return g; };
  const sw = run(null, { ...POST, gpu: false });
  const on = run((g) => cpuCard(g, () => {}), POST);
  assert.equal(on.rocksDone, true);
  assert.equal(fnv(on.R.bytes), fnv(sw.R.bytes));
  const off = run(() => ({ cost: COST.always, drawScene: () => false }), POST);
  assert.equal(off.rocksDone, false);
  assert.equal(fnv(off.R.bytes), fnv(sw.R.bytes));
});

test('what the card can\'t draw rides along: creatures, specks and the far points of light are drawn here after it, as ever', () => {
  const shot = SHOTS.dogfight, o = shot.opts(shot.t), far = { ...o.models[0], id: 'far', p: v3.add(o.cam.p, v3.mul(o.cam.f, 90)) }, speck = { mesh: 'speck', p: v3.add(o.cam.p, v3.mul(o.cam.f, 0.5)), glint: 1 };
  const g = new GraphicsRenderer();
  let plan = null;
  setGpuModelsForTest({ cost: COST.always, drawScene(R, p) { plan = p; return true; } });
  try { g.render(null, { ...o, models: [...o.models, far, speck], post: POST }, 1); } finally { setGpuModelsForTest(undefined); }
  assert.deepEqual(plan.cpu.map((m) => m.id || m.mesh), ['far', 'speck']);
  assert.equal(plan.on.length, o.models.length);
});

test('a lens (a black hole bending some of them) keeps every model on the processor: the card is not asked', () => {
  const g = new GraphicsRenderer();
  let asked = 0;
  setGpuModelsForTest({ cost: COST.always, drawScene() { asked++; return true; } });
  try {
    const shot = SHOTS.dogfight, o = shot.opts(shot.t);
    g.lensBends = () => true; // (as a hole's lens would for everything in its field)
    g.lensFor = () => ({ lens: true });
    g.render(null, { ...o, post: POST }, 1);
  } finally { setGpuModelsForTest(undefined); }
  assert.equal(asked, 0);
});

test('no card (or none chosen): the models as SpaceRenderer draws them, and no scene planned; the real drawer in Node is none', () => {
  setGpuModelsForTest(null);
  try {
    const g = new GraphicsRenderer(), shot = SHOTS.dogfight;
    g.render(null, { ...shot.opts(shot.t), post: POST }, 1);
    assert.equal(g.stats.gpuScene, null);
  } finally { setGpuModelsForTest(undefined); }
  assert.equal(gpuModels(), null, 'no card was ever made in Node');
  const g = new GraphicsRenderer(), shot = SHOTS.dogfight;
  g.render(null, { ...shot.opts(shot.t), post: { ...POST, gpu: false } }, 1);
  assert.equal(g.stats.gpuScene, null);
  assert.ok(Object.prototype.hasOwnProperty.call(GraphicsRenderer.prototype, 'sceneOnCard'));
});

test('the software-card gate: a software card (SwiftShader, llvmpipe) keeps a small scene on the processor; a real card takes the same; always is always', () => {
  const small = planOf(SHOTS.dogfight, 1).plan, station = planOf(SHOTS.stationApproach, 1).plan;
  small.polys = 100; small.px = 20000;
  assert.equal(worthSending(small, COST.software), false);
  assert.equal(worthSending(small, COST.card), false, 'one small ship is the processor\'s on a real card too');
  assert.equal(worthSending(small, COST.always), true);
  assert.equal(worthSending(station, COST.card), true, 'a station is worth the trip on a real card');
  assert.ok(COST.software.fixed > COST.card.fixed);
  // a scene not worth it: the processor draws it all and the card is never asked
  let asked = 0;
  const g = new GraphicsRenderer();
  setGpuModelsForTest({ cost: { fixed: Infinity, perPx: 0, perPoly: 0, perBoxPx: 0, margin: 1 }, drawScene() { asked++; return true; } });
  try { g.render(null, { ...SHOTS.dogfight.opts(12.5), post: POST }, 1); } finally { setGpuModelsForTest(undefined); }
  assert.equal(asked, 0);
  assert.equal(g.stats.gpuScene.sent, false);
});

test('the real card\'s drawer is built only where a card was made: in Node, gpuModels() is null and the warm-up is registered', () => {
  assert.equal(gpuModels(), null);
  assert.equal(typeof GpuModels.prototype.warm, 'function');
  assert.equal(typeof GpuModels.prototype.drawScene, 'function');
});

test('a shader that will not build loses only the models: the warm-up catches it, says so, and the drawer is none on that card (the worlds are not asked)', () => {
  const warns = [], was = console.warn;
  console.warn = (...a) => warns.push(a);
  // a card whose compiler fails: createShader gives something, the compile status is false, the log says why
  const gl = new Proxy({ COMPILE_STATUS: 1, VERTEX_SHADER: 2, FRAGMENT_SHADER: 3 }, {
    get(t, k) { if (k in t) return t[k]; if (k === 'getShaderParameter') return () => false; if (k === 'getShaderInfoLog') return () => 'boom'; if (k === 'isContextLost') return () => false; return () => ({}); },
  });
  const dev = { gl, generation: 41, probe: { renderer: 'SwiftShader' }, lost: false };
  // (warmModels now cleans up and rethrows, so context.js can record the models pass as left on the processor and go on with the others: tests/gpu-warm-skip.test.mjs)
  try { assert.throws(() => warmModels(dev), /boom/); } finally { console.warn = was; }
  assert.equal(modelsBroken(41), true);
  assert.equal(modelsBroken(42), false, 'another generation of the card (restored after a loss) tries again');
  assert.ok(warns.length === 1 && /would not build/.test(warns[0][0]));
  // the card chose its way: the frame is the processor's, the same, with the real drawer's answer 'none'
  assert.equal(gpuModels(), null);
});

test('a bounding box of an instance is the picture where the eye is inside it, nothing behind the eye, a tight box far off', () => {
  const view = { W: 320, H: 180, FOCAL };
  const base = { sc: 1, rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  assert.deepEqual(boxOf({ ...base, q: [0, 0, 0] }, 10, view), [0, 0, 319, 179], 'inside');
  assert.equal(boxOf({ ...base, q: [0, 0, 100] }, 10, view), null, 'behind (the eye 100 m past the model\'s middle, looking away)');
  const far = boxOf({ ...base, q: [0, 0, -1000] }, 10, view);
  assert.ok(far[2] - far[0] < 16 && far[3] - far[1] < 16 && far[0] > 150 && far[2] < 170, `${far}`);
  assert.equal(trianglesOf({ pts: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] }).length, 2);
});

test('the meshes the models chose: meshOf mirrors model()\'s choice, a built hull by its fitting, the survey ship by its triangles', () => {
  const shot = SHOTS.dogfight, o = shot.opts(shot.t);
  const lw = o.models.find((m) => m.cls && m.cls.id === 'latchwing'), a = meshOf(lw, M);
  assert.equal(a.src, npcMesh(lw.cls)); assert.equal(a.kind, 'poly');
  assert.equal(meshOf({ mesh: 'skiff' }, M).src, skiffMesh());
  assert.equal(meshOf({ mesh: 'rover', roverUtility: 'survey', roverKit: 'empty' }, M).src, beetleMesh('survey', 'empty'));
  assert.equal(meshOf({ mesh: 'nope' }, M).src, markerMesh(), 'anything else is a marker, as the processor has it');
  const sm = meshOf({ mesh: 'ship' }, M);
  assert.ok(sm === null || (sm.kind === 'ship' && sm.src === shipModel()));
});
