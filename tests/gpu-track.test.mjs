// A race's track on the graphics card (races on the GPU, stage 1: src/flight/gpu-track.js, gpu-track-src.js, the models' store and drawer, the sessions' hand-off), as far as Node can see
// it: the track store bakes each part once and keeps it for the race; the chunks off the screen are not drawn (the frustum test), the level is picked by distance, the outside parts are left
// out inside a closed tube, the card's budgets are above the processor's and hold over them; the hand-off the sessions make (gpuTrack) leaves the processor's own models exactly as they were
// when it is off; a card that is lost or fails gives the same frame from the processor; the Blender track chunk format (src/tracks/model.js, the importer's fixture) draws through the same
// store; the race scenes (dev/gpu-races-shots.js) go through a stand-in card the same as SOFTWARE; nothing depends on the picture's size. The card itself is tried in a browser
// (node tools/gpu-parity.mjs races).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { data } from './helpers.mjs';
import { raceShots } from '../dev/gpu-races-shots.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { planScene, ModelStore, COST, modelInstance, FLAG, KIND, recordAt, PT } from '../src/flight/gpu-models.js';
import { GpuModels, setGpuModelsForTest } from '../src/flight/gpu-models-draw.js';
import { TrackStore, TUNE, EQUAL_TUNE, planTrack, sphereBox, partName, TRACK_MESHES } from '../src/flight/gpu-track.js';
import { tubeSource, builtSource, blenderSource, blenderPolys, BLENDER_LODS } from '../src/flight/gpu-track-src.js';
import { POLY_BUDGET, RACER_TRIS } from '../src/flight/tubesession.js';
import { LODS, crystalMesh, chunkMesh, meshStats } from '../src/flight/tubemesh.js';
import { gpuTrackWanted } from '../src/render/gpu/context.js';
import { importTrack } from '../tools/track-import.mjs';
import { make, write, ID } from './fixtures/track-fixture.mjs';
import { v3 } from '../src/flight/world3d.js';
import * as MESH from '../src/flight/models.js';

const SHOTS = Object.fromEntries((await raceShots(data)).map((s) => [s.name, s]));
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
const viewOf = (r) => ({ W: r.R.w, H: r.R.h, FOCAL: r.R.focal });
const planOf = (shot, s = 1, tune = EQUAL_TUNE, store = new ModelStore(), edit = null) => {
  const r = new SpaceRenderer(); r.use(s);
  let o = shot.opts(true, tune);
  if (edit) o = edit(o);
  return { plan: planScene(store, o, { view: viewOf(r), AF: null, stations: [], models: o.models || [], M: { ...MESH }, rockShapes: SpaceRenderer.shapes() }), o, r, store };
};
const trackIds = (plan) => plan.on.filter((m) => /^race:(seg_|deck)/.test(m.id)).map((m) => m.id);

// ── 1. the store: each part baked once, kept for the race ──
test('a part is baked once by its name, and a polygon array by itself: the second ask is the same bake, the bytes counted once', () => {
  const store = new ModelStore(), K = { race: 1 }, T = store.trackFor(K);
  assert.equal(store.trackFor(K), T, 'the same track: the same store');
  const polys = [{ pts: [[0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0]], n: [0, 0, 1], c: [200, 100, 50], kind: 'ext' }];
  const a = T.part('seg_000', polys), b = T.part('seg_000', () => { throw new Error('made again'); });
  assert.equal(a, b); assert.equal(T.bakes, 1); assert.equal(a.tris, 2);
  assert.equal(T.bytes, a.verts.byteLength + a.table.byteLength);
  assert.equal(T.partOf(polys), a, 'a polygon array already in the store is its bake');
  const p2 = polys.slice(), c = T.partOf(p2);
  assert.notEqual(c, a); assert.equal(T.partOf(p2), c); assert.equal(T.bakes, 2);
  assert.ok(a.id.endsWith(':seg_000') && a.version === 1 && a.src === polys);
  assert.equal(partName('seg_012', 0), 'seg_012'); assert.equal(partName('seg_012', 1, true), 'seg_012_lod1_out');
});

test('a new track (or none) lets the old one go: its parts\' ids are handed to the card to delete; a lost card\'s new store starts afresh', () => {
  const store = new ModelStore(), T1 = store.trackFor('a');
  T1.part('x', [{ pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: null, c: [1, 2, 3], kind: 'ext' }]); T1.part('y', [{ pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: null, c: [1, 2, 3], kind: 'ext' }]);
  const T2 = store.trackFor('b');
  assert.notEqual(T1, T2); assert.deepEqual(store.droppedTrack.sort(), T1.ids().sort()); assert.equal(store.droppedTrack.length, 2);
  store.droppedTrack = null; store.endTrack();
  assert.equal(store.droppedTrack.length, 0, 'a store with no parts lets nothing go'); store.droppedTrack = null;
  // (a frame without a track hands the whole race back)
  const o = SHOTS.tubeFloor.opts(true, EQUAL_TUNE), r = new SpaceRenderer(); r.use(1);
  const s2 = new ModelStore(), env = { view: viewOf(r), AF: null, stations: [], M: { ...MESH }, rockShapes: SpaceRenderer.shapes() };
  const p = planScene(s2, o, { ...env, models: o.models }); assert.ok(p.track && p.track.parts > 10);
  const n = p.track.parts + [...s2.track.parts.values()].length * 0;
  planScene(s2, { ...o, track: undefined }, { ...env, models: o.models });
  assert.equal(s2.track, null); assert.ok(s2.droppedTrack.length >= n);
});

test('the card uploads a part once and lets a race\'s parts go when it is over (a stand-in context counts)', () => {
  const log = { buffers: 0, textures: 0, vaos: 0, bytes: 0, deleted: 0 };
  const gl = new Proxy({ ARRAY_BUFFER: 1, STATIC_DRAW: 2, STREAM_DRAW: 3, FLOAT: 4, TEXTURE_2D: 5, RGBA32F: 6, RGBA: 7, NEAREST: 8, CLAMP_TO_EDGE: 9, TEXTURE_MIN_FILTER: 10, TEXTURE_MAG_FILTER: 11, TEXTURE_WRAP_S: 12, TEXTURE_WRAP_T: 13 }, {
    get(t, k) { if (k in t) return t[k]; if (k === 'createBuffer') return () => { log.buffers++; return {}; }; if (k === 'createTexture') return () => { log.textures++; return {}; }; if (k === 'createVertexArray') return () => { log.vaos++; return {}; }; if (k === 'bufferData') return (a, d) => { log.bytes += d.byteLength; }; if (/^delete/.test(String(k))) return () => { log.deleted++; }; return () => {}; },
  });
  const g = Object.create(GpuModels.prototype);
  Object.assign(g, { gl, meshes: new Map(), last: { uploads: 0, bytes: 0 }, uploads: { meshes: 0, atlas: 0, bytes: 0 } });
  const store = new ModelStore(), T = store.trackFor('race'), tri = [{ pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: [0, 0, 1], c: [9, 9, 9], kind: 'ext' }];
  const e = T.part('p', tri);
  g.meshOf(e); g.meshOf(e); g.meshOf(e);
  assert.equal(g.uploads.meshes, 1); assert.equal(g.uploads.bytes, e.verts.byteLength + e.table.byteLength); assert.equal(log.buffers, 1);
  for (const id of T.ids()) { const m = g.meshes.get(id); g.dropMesh(m); g.meshes.delete(id); }
  assert.equal(log.deleted, 3); assert.equal(g.meshes.size, 0);
});

// ── 2. the frame: what is drawn ──
test('the chunks off the screen are not drawn: a camera turned away from the track draws none of the chunks the forward one does, and a chunk\'s sphere over the picture\'s edge is the frustum test', () => {
  const ahead = planOf(SHOTS.tubeFloor).plan, st = ahead.track.stats;
  assert.ok(st.chunks > 100 && st.drawn > 10 && st.drawn < st.chunks / 2, `${st.drawn} of ${st.chunks} chunks drawn`);
  assert.equal(st.far + st.cone + st.view + st.drawn, st.chunks, 'every chunk is accounted for: too far, behind or beside, off the screen, drawn');
  assert.ok(st.view > 0 && st.cone > 0 && st.far > 0, 'all three tests drop some');
  // (the camera turned about to look back: another set of chunks, and the ones that were ahead are gone)
  const turned = planOf(SHOTS.tubeFloor, 1, EQUAL_TUNE, new ModelStore(), (o) => ({ ...o, cam: { ...o.cam, f: o.cam.f.map((v) => -v), r: o.cam.r.map((v) => -v) } })).plan;
  const A = new Set(trackIds(ahead)), B = new Set(trackIds(turned)), both = [...A].filter((x) => B.has(x));
  assert.ok(B.size > 0 && both.length <= 2, `looking back draws ${B.size} chunks, ${both.length} of them also drawn looking ahead`);
  // (the box is the sphere's whole reach, however far off the axis: nothing the processor draws is lost)
  const I = { q: [0, 0, -100], rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], sc: 1 }, view = { W: 320, H: 180, FOCAL: 223 };
  assert.ok(sphereBox(I, 10, view), 'dead ahead');
  assert.equal(sphereBox({ ...I, q: [0, 0, 100] }, 10, view), null, 'behind the eye');
  assert.equal(sphereBox({ ...I, q: [-300, 0, -100] }, 10, view), null, 'far to the side');
  assert.deepEqual(sphereBox({ ...I, q: [0, 0, 1] }, 10, view), [0, 0, 319, 179], 'round the eye: the whole picture');
  const edge = sphereBox({ ...I, q: [-85, 0, -100] }, 10, view); // (a sphere whose middle is 40 degrees off the axis, the picture's edge 36, and whose edge reaches in)
  assert.ok(edge, 'a sphere reaching in at the edge is drawn');
});

test('the level of detail is by distance: the card\'s levels reach farther than the processor\'s, a chunk takes the level its distance asks, and the last takes the rest', () => {
  assert.ok(TUNE.lodScale > 1 && TUNE.far > EQUAL_TUNE.far && TUNE.triBudget > 10 * POLY_BUDGET);
  const eq = planOf(SHOTS.tubeFloor, 1, EQUAL_TUNE).plan.track.stats, own = planOf(SHOTS.tubeFloor, 1, TUNE).plan.track.stats;
  assert.ok(own.lod[0] > eq.lod[0] && own.drawn >= eq.drawn, `near chunks at full detail: ${own.lod[0]} (the processor's reach ${eq.lod[0]})`);
  // the picks: four chunks at 100, 300, 700 and 1300 m, each a stub with the tube's three levels, the instance made from its own distance
  const D = [100, 300, 700, 1300], one = [{ pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: null, c: [1, 2, 3], kind: 'ext' }];
  const chunks = D.map((d) => ({ id: `c${d}`, at: [0, 0, d], rad: 10, pose: { d }, levels: LODS.map((L, k) => ({ to: L.to, parts: () => [{ key: `c${d}_${k}`, polys: one }] })) }));
  const bake = () => ({ verts: new Float32Array(21), table: new Float32Array(44), nVerts: 3, nPolys: 1, tris: 1, radius: 1, groups: new Map() });
  const levels = (tune) => {
    const h = { key: 'k', chunks, eye: [0, 0, 0], fwd: null, tune, pose: (ch) => ({ p: [0, 0, 0], f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1], d: ch.pose.d }), fr: null, inClosed: false };
    const c = { store: new TrackStore(bake, {}, 'k'), instanceOf: (m) => ({ q: [0, 0, -m.d], rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], sc: 1, dm: m.d }), view: { W: 320, H: 180, FOCAL: 223 } };
    return planTrack(h, {}, c).items.map((it) => it.entry.id.split(':')[1]);
  };
  assert.deepEqual(levels(EQUAL_TUNE), ['c100_0', 'c300_1', 'c700_2', 'c1300_2']);
  assert.deepEqual(levels({ ...EQUAL_TUNE, lodScale: 2 }), ['c100_0', 'c300_0', 'c700_1', 'c1300_2'], 'the reach of each level scaled');
});

test('the outside parts (_out) are left out while the camera is inside a closed tube, and drawn outside it', () => {
  const inside = planOf(SHOTS.tubeFloor).plan, st = inside.track.stats;
  assert.equal(inside.on.some((m) => /_out$/.test(m.id)), false);
  assert.ok(st.outSkipped > 0 && st.outSkipped >= st.drawn - 2, `${st.outSkipped} outside parts skipped for ${st.drawn} chunks`);
  const out = planOf(SHOTS.tubeFloor, 1, EQUAL_TUNE, new ModelStore(), (o) => ({ ...o, track: { ...o.track, inClosed: false } })).plan;
  assert.ok(out.on.filter((m) => /_out$/.test(m.id)).length > st.drawn / 2, 'outside the tube they are drawn');
  assert.equal(out.track.stats.outSkipped, 0);
  assert.ok(out.track.stats.tris > st.tris, 'and cost triangles');
});

test('over the card\'s budget the farthest take their lightest level and are then dropped; a near chunk of 12,000 triangles is drawn whole', () => {
  const T = { ...TUNE, triBudget: 4000 };
  const small = planOf(SHOTS.tubeFloor, 1, T).plan.track.stats, big = planOf(SHOTS.tubeFloor, 1, TUNE).plan.track.stats;
  assert.ok(small.demoted > 0 && small.tris <= 4000, `${small.demoted} demoted, ${small.dropped} dropped, ${small.tris} triangles in 4000`);
  assert.ok(big.demoted === 0 && big.dropped === 0 && big.tris > small.tris);
  // (a Blender chunk's size: 12,000 triangles in one near chunk)
  const rect = (i) => ({ pts: [[i % 100, Math.floor(i / 100), 0], [i % 100 + 1, Math.floor(i / 100), 0], [i % 100 + 1, Math.floor(i / 100) + 1, 0], [i % 100, Math.floor(i / 100) + 1, 0]], n: [0, 0, 1], c: [150, 150, 160], kind: 'ext' });
  const polys = Array.from({ length: 6000 }, (_, i) => rect(i)), chunk = { id: 'fat', at: [0, 0, 60], rad: 80, pose: { p: [0, 0, 0] }, levels: [{ to: Infinity, parts: () => [{ key: 'fat', polys }] }] };
  const store = new ModelStore(), h = { key: 'fat', chunks: [chunk], eye: [0, 0, 0], fwd: null, pose: () => ({ p: [0, 0, 0.06], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }), fr: null, inClosed: false };
  const r = new SpaceRenderer(); r.use(1);
  const plan = planScene(store, { scene: null, cam: { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, t: 0, track: h }, { view: viewOf(r), AF: null, stations: [], models: [], M: { ...MESH }, rockShapes: null });
  assert.equal(plan.track.stats.drawn, 1); assert.equal(plan.track.stats.tris, 12000); assert.equal(plan.draws.length, 1);
  assert.ok(plan.draws[0].entry.nVerts === 36000 && plan.track.bytes > 12000 * 80);
  // (and the processor's own numbers are as they were)
  assert.equal(POLY_BUDGET, 9000); assert.equal(RACER_TRIS, 24000); assert.deepEqual(LODS.map((l) => l.to), [160, 600, 1400]);
});

// ── 3. the sessions' hand-off ──
test('with gpuTrack off a session hands the processor its models exactly as before (the chunks among them, no hand-off); on, the chunks leave the models and a hand-off comes with cpu() that makes them again', () => {
  for (const name of ['tubeFloor', 'builtRaceway', 'groundCircuit', 'waterRace']) {
    const S = SHOTS[name].session; S.lastDt = 0;
    S.gpuTrack = false; const off = S.view(), ids = (v) => v.models.map((m) => m.id);
    assert.equal(off.track, undefined, `${name}: no hand-off with it off`);
    S.gpuTrack = true; const on = S.view(); S.gpuTrack = false;
    assert.ok(on.track && on.track.key === S.track, `${name}: the hand-off names the track`);
    if (name === 'tubeFloor' || name === 'builtRaceway') {
      const chunk = (m) => /^race:(seg_|deck)/.test(m.id);
      assert.ok(off.models.some(chunk) && !on.models.some(chunk), `${name}: the chunks moved from the models to the hand-off`);
      assert.ok(on.track.chunks.length > 20);
      const back = on.track.cpu(), want = off.models.filter(chunk);
      assert.equal(back.length, want.length, `${name}: cpu() is the processor's own chunks`);
      assert.deepEqual(back.map((m) => m.id).sort(), want.map((m) => m.id).sort());
      assert.equal(back.every((m) => m.poly.length > 0), true);
    } else { assert.deepEqual(ids(on), ids(off)); assert.equal(on.track.chunks.length, 0); }
    assert.deepEqual(off.cam, S.view().cam, `${name}: two views of a held session are the same picture`);
  }
});

test('the models the card keeps for a race are the track\'s pieces; the racers\' craft are the models\' own', () => {
  assert.deepEqual([...TRACK_MESHES].sort(), ['built', 'chevron', 'gate', 'pylon']);
  const { plan, store } = planOf(SHOTS.tubeFloor);
  const racers = plan.on.filter((m) => m.mesh === 'speeder');
  assert.ok(racers.length >= 1);
  assert.ok(plan.draws.some((d) => d.entry.track) && plan.draws.some((d) => !d.entry.track), 'both stores in the pass');
  assert.ok(store.track.parts.size > 20 && store.bakes >= 1);
  // a crystal is one array a kind, so its mesh is baked once for the race
  assert.equal(crystalMesh('boost'), crystalMesh('boost')); assert.notEqual(crystalMesh('boost'), crystalMesh('over'));
  const again = planOf(SHOTS.tubeFloor, 1, EQUAL_TUNE, store).plan;
  assert.equal(again.track.bakes, store.track.bakes, 'a second frame bakes nothing more');
});

// ── 4. the card lost, the card failing ──
const POSTS = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
function frameFor(name, gpu, stand = undefined) {
  const shot = SHOTS[name], g = new GraphicsRenderer();
  setGpuModelsForTest(stand);
  try { g.render(null, { ...shot.opts(gpu, EQUAL_TUNE), post: { ...POSTS, gpu } }, 1); } finally { setGpuModelsForTest(undefined); }
  return g;
}
const sameBytes = (a, b) => fnv(a.R.bytes) === fnv(b.R.bytes) && fnv(new Uint8Array(a.R.depth.buffer)) === fnv(new Uint8Array(b.R.depth.buffer));
const diffPct = (a, b) => { let n = 0; for (let k = 0; k < a.R.w * a.R.h; k++) { const o = k * 4; if (a.R.bytes[o] !== b.R.bytes[o] || a.R.bytes[o + 1] !== b.R.bytes[o + 1] || a.R.bytes[o + 2] !== b.R.bytes[o + 2]) n++; } return (100 * n) / (a.R.w * a.R.h); };
/** A stand-in card that "draws exactly as the processor does": the models the plan names, drawn by the processor's drawers. */
const cpuCard = (g, count) => ({ cost: COST.always, drawScene(R, plan, o) { count(plan); for (const m of plan.on) g.model(m, o); if (plan.nRocks) g.rocks(o); return true; } });

test('a card lost or failing gives the same frame from the processor: the handed-over track is drawn by cpu(), the same pixels as SOFTWARE', () => {
  for (const name of ['tubeFloor', 'builtRaceway']) {
    const sw = frameFor(name, false);
    // (a card that fails the scene)
    let asked = 0; const g = new GraphicsRenderer();
    setGpuModelsForTest({ cost: COST.always, drawScene() { asked++; return false; } });
    try { g.render(null, { ...SHOTS[name].opts(true, EQUAL_TUNE), post: { ...POSTS, gpu: true } }, 1); } finally { setGpuModelsForTest(undefined); }
    assert.equal(asked, 1, `${name}: the card was asked`);
    assert.equal(g.stats.gpuScene.ok, false); assert.equal(g.stats.gpuModels, null);
    assert.ok(diffPct(sw, g) < 0.01, `${name}: the same frame from the processor (${diffPct(sw, g).toFixed(4)}% of pixels differ: the order two coplanar polygons were drawn in)`);
    // (no card at all: lost, or never made)
    const lost = frameFor(name, true, null);
    assert.ok(diffPct(sw, lost) < 0.01, `${name}: with the card gone`);
    assert.equal(lost.stats.gpuScene, null);
  }
});

test('the card is always sent a handed-over track, whatever the scene\'s cost; without one it is weighed as ever', () => {
  const never = { fixed: Infinity, perPx: 0, perPoly: 0, perBoxPx: 0, margin: 1 };
  let asked = 0;
  const run = (shot, hand) => { const g = new GraphicsRenderer(); setGpuModelsForTest({ cost: never, drawScene() { asked++; return true; } }); try { g.render(null, { ...SHOTS[shot].opts(hand, EQUAL_TUNE), post: { ...POSTS, gpu: true } }, 1); } finally { setGpuModelsForTest(undefined); } return g; };
  assert.equal(run('tubeFloor', true).stats.gpuScene.sent, true); assert.equal(asked, 1);
  assert.equal(run('tubeFloor', false).stats.gpuScene.sent, false); assert.equal(asked, 1);
});

test('the race scenes through a stand-in card that draws as the processor does: the same picture as SOFTWARE (within the order of coplanar polygons), and the card\'s own numbers', () => {
  for (const name of Object.keys(SHOTS)) {
    const sw = frameFor(name, false);
    let plan = null; const g = new GraphicsRenderer();
    setGpuModelsForTest(cpuCard(g, (p) => { plan = p; }));
    try { g.render(null, { ...SHOTS[name].opts(true, EQUAL_TUNE), post: { ...POSTS, gpu: true } }, 1); } finally { setGpuModelsForTest(undefined); }
    assert.equal(g.stats.gpuScene.ok, true, name);
    // (a built deck's level is the processor's by the speeder's distance less the chunk's radius, the card's by the camera's less 0.55 of it: a chunk near the 420 m line may take the other level, a few pixels of markings)
    const tol = name.startsWith('built') ? 0.1 : 0.02;
    assert.ok(diffPct(sw, g) < tol, `${name}: ${diffPct(sw, g).toFixed(4)}% of pixels differ`);
    assert.ok(plan.track && plan.track.parts >= 0 && plan.draws.length >= 5, `${name}: ${plan.draws.length} draw calls`);
    const sc = g.stats.gpuScene;
    assert.equal(sc.draws, plan.draws.length); assert.ok(sc.track && sc.track.bytes >= 0);
  }
});

test('nothing is the picture\'s size: the same frame at render scales 1 and 2 hands the card the same chunks, levels and triangles', () => {
  for (const name of ['tubeFloor', 'builtRaceway']) {
    const a = planOf(SHOTS[name], 1).plan, b = planOf(SHOTS[name], 2).plan;
    assert.deepEqual(a.track.stats.lod, b.track.stats.lod); assert.equal(a.track.stats.tris, b.track.stats.tris); assert.equal(a.draws.length, b.draws.length);
    assert.equal(trackIds(a).join(), trackIds(b).join(), `${name}`);
  }
  const r1 = new SpaceRenderer(), r2 = new SpaceRenderer(); r1.use(1); r2.use(3);
  assert.equal(r2.R.w, 3 * r1.R.w);
});

test('gpuTrackWanted: GPU on a real card; a software card keeps the track on the processor unless ?gputrack=1 asks (the tests and the pictures)', () => {
  assert.equal(gpuTrackWanted({ path: 'gpu', softwareGpu: false }, ''), true);
  assert.equal(gpuTrackWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), false);
  assert.equal(gpuTrackWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gputrack=1'), true);
  assert.equal(gpuTrackWanted({ path: 'software' }, '?gputrack=1'), false);
  assert.equal(gpuTrackWanted(null, ''), false);
});

// ── 5. the Blender track format through the same store ──
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-track-'));
const FIX = importTrack(ID, write(path.join(tmp(), ID), make())).track;

test('a Blender track\'s chunks (the importer\'s fixture) are the card\'s: segments of near, light and outside chunks, their polygons made from the module with the material\'s color, texture, glass and glow', () => {
  const src = blenderSource(FIX), segs = FIX.bySeg.length;
  assert.equal(blenderSource(FIX), src, 'built once, kept on the module');
  assert.equal(src.chunks.length, segs); assert.equal(segs, 4);
  const c0 = src.chunks[0], near = c0.levels[0].parts(), far = c0.levels[1].parts();
  assert.deepEqual(near.map((p) => [p.key, !!p.out]), [[`${ID}:seg_000`, false], [`${ID}:seg_000_out`, true]]);
  assert.deepEqual(far.map((p) => [p.key, !!p.out]), [[`${ID}:seg_000_lod1`, false]], 'the light level has no outside part');
  const P = blenderPolys(FIX, FIX.chunks[FIX.bySeg[0].near]), kinds = new Set(P.map((q) => q.kind));
  assert.ok(P.length > 20 && kinds.has('ext') && kinds.has('glass'), [...kinds].join());
  assert.ok(P.every((q) => q.pts.length >= 3 && Math.abs(Math.hypot(...q.n) - 1) < 1e-6 && q.noCull));
  const tex = P.filter((q) => q.tex);
  assert.ok(tex.length > 10 && tex.every((q) => q.uv && q.uv.length === q.pts.length && q.tex.w === 8 && q.tex.wrap), 'the wall material\'s texture and texels');
  assert.ok(P.some((q) => q.kind === 'glass' && q.c.join() === FIX.materials.glass.tint.join()), 'glass: its tint');
  const lamps = blenderPolys(FIX, FIX.chunks[FIX.bySeg[0].nearOut]);
  assert.ok(lamps.some((q) => q.kind === 'lamp'), 'the light strip glows');
  assert.ok(P.every((q) => q.pts.every((p) => Math.hypot(...p) <= FIX.chunks[FIX.bySeg[0].near].r + 1)), 'in a frame of its own, the chunk\'s middle the origin');
  assert.ok(BLENDER_LODS[0] > 0 && BLENDER_LODS[1] === Infinity);
});

test('a Blender track uploads and draws by the same store: baked once with its texture in the atlas, drawn by distance, its outside left out in the tube', () => {
  const src = blenderSource(FIX), first = src.chunks[0], at = first.at, rad = first.rad;
  // the world: a flat stand-in (km), the chunk's frame turned as its pose says; the camera 20 m inside the first segment looking along +x
  const KM = 0.001, world = (c) => [c[0] * KM, c[1] * KM, c[2] * KM];
  const cam = { p: world([at[0] - 20, at[1], at[2]]), f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] };
  const hand = (inClosed) => ({ key: FIX, kind: 'blender', chunks: src.chunks, eye: [at[0] - 20, at[1], at[2]], fwd: [1, 0, 0], tanH: 3, pose: (ch) => ({ p: world(ch.at), f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] }), fr: null, inClosed, tune: EQUAL_TUNE });
  const r = new SpaceRenderer(); r.use(1);
  const store = new ModelStore(), plan = (inClosed) => planScene(store, { scene: null, cam, t: 0, track: hand(inClosed) }, { view: viewOf(r), AF: null, stations: [], models: [], M: { ...MESH }, rockShapes: null });
  const a = plan(true);
  assert.ok(a && a.track.stats.drawn >= 1 && a.track.stats.parts >= 1, JSON.stringify(a && a.track.stats));
  const e = a.draws[0].entry;
  assert.ok(e.track && e.nVerts > 0 && e.tris >= 20);
  assert.ok(store.atlas.entries.length >= 1, 'the wall texture went into the card\'s atlas');
  // (a polygon record with a texture carries its atlas index and the EXTTEX flag; glass and lamps their kinds)
  const rec = (i) => Array.from(e.table.slice(recordAt(i), recordAt(i) + PT * 4));
  const kindsSeen = new Set(), flags = new Set();
  for (let i = 0; i < e.nPolys; i++) { const q = rec(i); kindsSeen.add(q[7]); flags.add(q[27] & FLAG.EXTTEX ? 'tex' : 'plain'); }
  assert.ok(kindsSeen.has(KIND.ext) && kindsSeen.has(KIND.glass) && flags.has('tex'), `${[...kindsSeen]} ${[...flags]}`);
  assert.ok(a.on.every((m) => !/_out$/.test(m.id)), 'inside the closed tube: no outside parts');
  const out = plan(false);
  assert.ok(out.on.some((m) => /_out/.test(m.id)), 'outside it they are drawn');
  const bakes = store.track.bakes; plan(false);
  assert.equal(store.track.bakes, bakes, 'baked once');
  // a different camera far down the track: the near chunk's light level
  const far = planScene(store, { scene: null, cam: { ...cam, p: world([at[0] - 700, at[1], at[2]]) }, t: 0, track: { ...hand(true), eye: [at[0] - 700, at[1], at[2]] } }, { view: viewOf(r), AF: null, stations: [], models: [], M: { ...MESH }, rockShapes: null });
  assert.ok(far.on.some((m) => /_lod1$/.test(m.id)) && rad > 0, 'far: the light level');
});

test('the fixture\'s chunk format and the tube\'s own are one thing to the store: a mesh of polygons with a frame and a radius', () => {
  const tube = tubeSource(SHOTS.tubeFloor.session.track), built = builtSource(SHOTS.builtRaceway.session.track), bl = blenderSource(FIX);
  for (const s of [tube, built, bl]) for (const ch of s.chunks.slice(0, 3)) {
    assert.ok(Number.isFinite(ch.rad) && ch.rad > 0 && ch.at.length === 3 && ch.at.every(Number.isFinite) && typeof ch.id === 'string');
    assert.ok(ch.levels.length >= 2 && ch.levels.every((L) => typeof L.to === 'number' && typeof L.parts === 'function'));
    for (const L of ch.levels) for (const p of L.parts({ night: false })) { assert.ok(typeof p.key === 'string'); const polys = typeof p.polys === 'function' ? p.polys() : p.polys; assert.ok(polys.length > 0); }
  }
  assert.equal(tubeSource(SHOTS.tubeFloor.session.track), tube, 'kept on the track');
  const m = chunkMesh(SHOTS.tubeFloor.session.track, 5, 0); assert.ok(meshStats(m.inner).tris > 500);
  void v3;
});
