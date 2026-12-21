// Driving the Beetle at 60 fps (docs/perf/rover-drive/): what the frame's processor-side work was and what each fix keeps. The fixes change no picture: the close-detail cells are the same cells,
// the sky is the same sky, the Beetle's posed parts are the same records and corners, far water's waves are only worked out less often, the aft camera is drawn less often only where it is slow,
// and the Beetle's levels are made ahead as the very objects the deploy frame would have made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SpaceRenderer, detailWindow, DETAIL_KEEP } from '../src/flight/render.js';
import { seaDistance } from '../src/flight/ground.js';
import { windDue, WIND_FAR_KM, WIND_STILL_KM, WIND_FAR_EVERY } from '../src/flight/gpu-sea-draw.js';
import { bakeDynamic, bakePolys, bakePolysGen, ModelStore, PT, VERT } from '../src/flight/gpu-models.js';
import { applyAffine, applyAffineN, turnAbout, loadBeetle, beetlePolys, beetlePolysGen, resetBeetle } from '../src/vehicles/trailglass.js';
import { warmBeetle, resetBeetleWarm, warmState, WARM_PIECES } from '../src/flight/beetle-warm.js';
import { feedEvery, feedCost } from '../src/flight/rover-feed.js';
import { hash } from '../src/render/gfx.js';
import { data } from './helpers.mjs';
import { v3, rotate, relief } from '../src/flight/world3d.js';
import { groundGrids } from '../src/flight/ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { staticTris, frameRecords, TRIS, DYN_TEXELS, HOLD_K } from '../src/flight/gpu-ground.js';
import { groundShots } from '../dev/gpu-ground-shots.js';
import * as M from '../src/flight/models.js';
import { planScene, instAt, FLAG, xfRow, recordAt, setBeetleXf, BT } from '../src/flight/gpu-models.js';
import { posePoly, rigOf, restState, beetleModel } from '../src/vehicles/trailglass.js';
import { btOf } from '../src/flight/roverbody.js';
import { MODELS_VS } from '../src/flight/gpu-models-glsl.js';

// ───────── the close detail's cells ─────────
/** What the old scan did: every cell of the square, the items that are there, in order. */
function brute(cell, ll, dth, nCell) {
  const out = [], i0 = Math.floor(ll.lat / dth);
  for (let i = i0 - nCell; i <= i0 + nCell; i++) {
    const lat = (i + 0.5) * dth, dph = dth / Math.max(0.15, Math.cos(lat)), j0 = Math.floor(ll.lon / dph), m = Math.ceil(nCell * dth / dph) + 1;
    for (let j = j0 - m; j <= j0 + m; j++) { const it = cell(i, j); if (it) out.push([i, j, it]); }
  }
  return out;
}
/** What render.js detail() does with the window. */
function viaWindow(win, ll, dth, nCell) {
  const out = [], i0 = Math.floor(ll.lat / dth);
  for (let i = i0 - nCell; i <= i0 + nCell; i++) {
    const row = win.rows[i - win.i0], dph = row.dph, j0 = Math.floor(ll.lon / dph), m = Math.ceil(nCell * dth / dph) + 1, jhi = j0 + m;
    for (let q = row.start(j0 - m); q < row.js.length; q++) { const j = row.js[q]; if (j > jhi) break; out.push([i, j, row.its[q]]); }
  }
  return out;
}

test('the close-detail window walks the same cells as the whole square, as the eye moves', () => {
  const items = new Map();
  let made = 0;
  const cell = (i, j) => { const k = `${i}:${j}`; if (!items.has(k)) { made++; items.set(k, hash(i, j, 7) < 0.4 ? { i, j } : null); } return items.get(k); };
  for (const [dth, nCell, lat0] of [[7 / 1000 / 6371, 25, 0.62], [40 / 1000 / 6371, 18, -1.2], [110 / 1000 / 6371, 5, 1.3]]) {
    const dc = { wins: [] };
    let ll = { lat: lat0, lon: 0.4 }, rebuilt = 0, last = null;
    for (let f = 0; f < 400; f++) {
      ll = { lat: ll.lat + dth * 0.11, lon: ll.lon + dth * 0.17 * (f < 200 ? 1 : -1) };
      const win = detailWindow(dc, 0, ll, dth, nCell, cell);
      if (win !== last) { rebuilt++; last = win; }
      const a = brute(cell, ll, dth, nCell), b = viaWindow(win, ll, dth, nCell);
      assert.equal(b.length, a.length, `frame ${f}: the same number of cells with something`);
      for (let q = 0; q < a.length; q++) assert.ok(a[q][0] === b[q][0] && a[q][1] === b[q][1] && a[q][2] === b[q][2], `frame ${f}: cell ${q} the same, in the same order`);
    }
    assert.ok(rebuilt >= 2 && rebuilt < 100, `the window was gathered ${rebuilt} times in 400 frames (every ${DETAIL_KEEP} cells or so, not every frame)`);
  }
});

test('a window is gathered again when the eye jumps (a teleport, the far side of the antimeridian)', () => {
  const cell = (i, j) => (hash(i, j, 3) < 0.5 ? { i, j } : null), dth = 40 / 1000 / 6371, dc = { wins: [] };
  let ll = { lat: 0.2, lon: 3.14 };
  const w1 = detailWindow(dc, 0, ll, dth, 18, cell);
  ll = { lat: 0.2, lon: -3.14 };
  const w2 = detailWindow(dc, 0, ll, dth, 18, cell);
  assert.notEqual(w1, w2);
  assert.deepEqual(viaWindow(w2, ll, dth, 18).map((x) => x.slice(0, 2)), brute(cell, ll, dth, 18).map((x) => x.slice(0, 2)));
});

// ───────── the sky ─────────
test('the sky is the formula\'s sky, and a view that has not moved is copied, not worked out again', () => {
  const r = new SpaceRenderer(), cam = { p: [0, 0, 0], f: [0.3, 0.5, 0.81], r: [0.9, -0.3, 0.1], u: [-0.2, 0.7, 0.6] };
  const air = { up: [0.1, 0.2, 0.97], L: [0.6, 0.3, 0.74], c: [150, 190, 255], k: 0.8, fs: 0 };
  const W = r.R.w, H = r.R.h, FOCAL = r.R.focal, o = { cam, scene: { sys: { id: 'x' } } };
  r.drawSky(o, air);
  const { f, r: rr, u } = cam, { up, L, c, k } = air;
  let worst = 0;
  const ref = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) {
    const dy = -(y + 0.5 - H / 2) / FOCAL;
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - W / 2) / FOCAL;
      const d0 = f[0] + rr[0] * dx + u[0] * dy, d1 = f[1] + rr[1] * dx + u[1] * dy, d2 = f[2] + rr[2] * dx + u[2] * dy, il = 1 / Math.sqrt(1 + dx * dx + dy * dy);
      const h = 1 - Math.max(0, (d0 * up[0] + d1 * up[1] + d2 * up[2]) * il), sc = (d0 * L[0] + d1 * L[1] + d2 * L[2]) * il, s = Math.max(0, sc);
      const s2 = s * s, s4 = s2 * s2, kk = k * (0.4 + 0.6 * h * h) + k * s4 * s4 * s4 * 0.8;
      const r0 = (3 + c[0] * kk) | 0, g0 = (4 + c[1] * kk) | 0, b0 = (9 + c[2] * kk) | 0;
      ref[y * W + x] = (255 << 24) | ((b0 < 0 ? 0 : b0 > 255 ? 255 : b0) << 16) | ((g0 < 0 ? 0 : g0 > 255 ? 255 : g0) << 8) | (r0 < 0 ? 0 : r0 > 255 ? 255 : r0);
    }
  }
  for (let i = 0; i < ref.length; i++) { const a = r.R.color[i], b = ref[i]; worst = Math.max(worst, Math.abs((a & 255) - (b & 255)), Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)), Math.abs(((a >> 16) & 255) - ((b >> 16) & 255))); }
  assert.ok(worst <= 1, `no channel is more than one level off the formula (worst ${worst})`);
  const first = Uint32Array.from(r.R.color);
  r.R.color.fill(0);
  r.drawSky(o, air);
  assert.deepEqual(Array.from(r.R.color), Array.from(first), 'the second frame, with the view where it was, is the first\'s sky');
  r.drawSky({ ...o, cam: { ...cam, f: [0.31, 0.5, 0.8], } }, air);
  assert.notDeepEqual(Array.from(r.R.color), Array.from(first), 'a view that turned gets its own sky');
});

// ───────── far water ─────────
test('the wind sea is worked out every frame for near water, one frame in four (staggered) for far, and not again for water out of sight', () => {
  const due = (d, layer, ticks) => ticks.filter((t) => windDue(d, t, layer, true)).length;
  const ticks = Array.from({ length: 40 }, (_, i) => i + 1);
  assert.equal(due(0, 0, ticks), 40);
  assert.equal(due(WIND_FAR_KM, 1, ticks), 40, 'at the edge of near');
  assert.equal(due(WIND_FAR_KM + 1, 0, ticks), 40 / WIND_FAR_EVERY);
  assert.equal(due(WIND_FAR_KM + 1, 1, ticks), 40 / WIND_FAR_EVERY);
  assert.ok(ticks.every((t) => !(windDue(3, t, 0, true) && windDue(3, t, 1, true) && windDue(3, t, 2, true))), 'the grids\' turns are staggered: not all in one frame');
  assert.equal(due(WIND_STILL_KM + 1, 0, ticks), 0);
  assert.equal(due(Infinity, 0, ticks), 0, 'no sea in any ring');
  assert.equal(windDue(Infinity, 5, 0, false), true, 'a grid that was never sent is sent');
});

test('the sea\'s distance is the nearest sea vertex of the rings, less its cell', () => {
  const n = 5, pos = new Float64Array(n * n * 3);
  for (let i = 0; i < n * n; i++) { pos[i * 3] = (i % n) * 1; pos[i * 3 + 1] = Math.floor(i / n) * 1; pos[i * 3 + 2] = 0; } // (a lattice, 1 km apart)
  const sea = new Uint8Array(n * n); sea[n * n - 1] = 1; // the far corner (4, 4)
  const mk = (seaBits) => ({ n, pos, g: 0.5, memo: [null, null, null, { sea: seaBits, river: new Uint8Array(n * n), cols: [] }] });
  const body = { seas: true, b: { type: 'earth_like' } };
  const d = seaDistance(body, [mk(sea)], [0, 0, 0], 1);
  assert.ok(Math.abs(d - (Math.hypot(4, 4) - 0.5)) < 1e-9, `${d}`);
  assert.equal(seaDistance(body, [mk(new Uint8Array(n * n))], [0, 0, 0], 1), Infinity, 'no sea vertex: infinite');
  assert.equal(seaDistance({ seas: false }, [mk(sea)], [0, 0, 0], 1), Infinity, 'a world with no seas');
  sea[0] = 1;
  assert.equal(seaDistance(body, [mk(sea)], [0.2, 0, 0], 1), 0, 'in the sea: 0');
});

// ───────── the Beetle's posed parts ─────────
const poly = (extra = {}) => ({ pts: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0.2]], n: [0, 0, 1], c: [120, 130, 140], kind: 'ext', part: 'arm_upper_front_port', ...extra });
function posedLikeBefore(p, A) { // (trailglass.js posePoly's: the polygon as an object)
  const q = { ...p, pts: p.pts.map((v) => applyAffine(A, v)), n: applyAffineN(A, p.n), grp: undefined };
  if (p.wheel) q.wheel = { ...p.wheel, center: applyAffine(A, p.wheel.center) };
  return q;
}
test('a posed polygon written straight into the stream is the polygon posed first and baked', () => {
  const env = { atlas: null, stationTex: null };
  const A = turnAbout([0.3, 0.1, 0.5], [1, 0.2, 0], 0.37);
  const wheel = { center: [2.5, 1.7, 0.72], steer: true, dx: 3.9, side: 1, halfTrack: 1.688, L: 3.9, nospin: false };
  const ps = [poly(), poly({ wheel, tag: 'btsw', i: 3, pad: 2, kind: 'lamp' }), poly({ two: true, noCull: true })];
  const before = bakeDynamic(ps.map((p, i) => ({ p: posedLikeBefore(p, A), slot: i + 1 })), env);
  const after = bakeDynamic(ps.map((p, i) => ({ xf: { xf: true, p, A }, slot: i + 1 })), env);
  assert.equal(after.nVerts, before.nVerts);
  assert.equal(after.nPolys, before.nPolys);
  for (let i = 0; i < before.verts.length; i++) assert.ok(Math.abs(after.verts[i] - before.verts[i]) < 1e-5, `vertex float ${i}: ${after.verts[i]} vs ${before.verts[i]}`);
  for (let i = 0; i < before.table.length; i++) assert.ok(Math.abs(after.table[i] - before.table[i]) < 1e-5, `record float ${i}: ${after.table[i]} vs ${before.table[i]}`);
  // (unmoved: the same polygon, a group's part at rest)
  const rest = bakeDynamic(ps.map((p, i) => ({ p: { ...p, grp: undefined }, slot: i + 1 })), env), still = bakeDynamic(ps.map((p, i) => ({ xf: { xf: true, p, A: null }, slot: i + 1 })), env);
  assert.deepEqual(Array.from(still.verts), Array.from(rest.verts));
  assert.deepEqual(Array.from(still.table), Array.from(rest.table));
});

test('the baked mesh made in slices is the baked mesh made whole', () => {
  const env = { atlas: null, stationTex: null }, ps = Array.from({ length: 50 }, (_, i) => poly({ part: `p${i}`, pts: [[i, 0, 0], [i + 1, 0, 0], [i + 1, 1, 0]] }));
  const whole = bakePolys(ps, env), job = bakePolysGen(ps, env, 7);
  let slices = 0, got;
  for (;;) { const r = job.next(); if (r.done) { got = r.value; break; } slices++; }
  assert.ok(slices >= 6, `${slices} slices`);
  assert.deepEqual(Array.from(got.verts), Array.from(whole.verts));
  assert.deepEqual(Array.from(got.table), Array.from(whole.table));
  assert.equal(got.radius, whole.radius);
});

// ───────── the Beetle ahead of its deploy ─────────
test('the Beetle is made ready in slices, as the objects the deploy frame would have made', async () => {
  resetBeetle(); resetBeetleWarm();
  const store = new ModelStore(), sent = [], drawer = { store, meshOf: (e) => sent.push(e.id) };
  let calls = 0, worst = 0;
  const t0 = performance.now();
  while (!warmBeetle(() => drawer, 1.5)) {
    calls++;
    if (calls === 1) await loadBeetle();
    worst = Math.max(worst, warmState().worst);
    assert.ok(calls < 100000, 'it finishes');
  }
  const st = warmState();
  assert.ok(st.done && !st.error, `done (${st.error || ''})`);
  assert.ok(calls > 20, `${calls} frames of a millisecond or two, not one`);
  for (const p of WARM_PIECES) {
    if (!beetlePolys(p.opts).length) continue;
    const label = `${p.label}#${store.uid(beetlePolys(p.opts))}`, e = store.meshes.get(label); // (the label planScene bakes the Beetle's meshes under)
    assert.ok(e, `${p.label} is baked`);
    assert.equal(e.src, beetlePolys(p.opts), `${p.label}: its source is the polygons beetlePolys keeps, the very array the deploy frame asks for`);
    assert.ok(e.src.beetle, 'tagged as the Beetle\'s (posed by its rig)');
    assert.ok(sent.includes(label), `${p.label} is on the card`);
  }
  const bakes = store.bakes;
  for (const p of WARM_PIECES) if (beetlePolys(p.opts).length) { const label = `${p.label}#${store.uid(beetlePolys(p.opts))}`; assert.equal(store.mesh(label, beetlePolys(p.opts)), store.meshes.get(label)); }
  assert.equal(store.bakes, bakes, 'the deploy frame bakes nothing new');
  assert.ok(performance.now() - t0 < 60000);
});

test('beetlePolys made in slices is beetlePolys made whole, and the same array once kept', async () => {
  resetBeetle(); await loadBeetle();
  const job = beetlePolysGen({ level: 'lod2' }, 200);
  let slices = 0, got;
  for (;;) { const r = job.next(); if (r.done) { got = r.value; break; } slices++; }
  assert.ok(slices >= 5, `${slices} slices`);
  const again = beetlePolys({ level: 'lod2' });
  assert.equal(again, got, 'kept: the same array');
  assert.ok(again.length > 5000);
});

// ───────── the aft camera ─────────
test('the aft camera is drawn every 0.1 s, less often where it is slow', () => {
  assert.equal(feedEvery(0), 0.1);
  assert.equal(feedEvery(5), 0.1);
  assert.equal(feedEvery(6), 0.1);
  assert.ok(Math.abs(feedEvery(12) - 0.2) < 1e-9);
  assert.equal(feedEvery(500), 0.5, 'never less often than twice a second');
  assert.equal(feedCost(0, 10), 10);
  assert.ok(Math.abs(feedCost(10, 20) - 13) < 1e-9);
});

// ───────── the tools ─────────
test('profile-summary --game reads the frame of the game (render/app.js), not the benchmark\'s', () => {
  const node = (id, name, url, children = []) => ({ id, callFrame: { functionName: name, url, lineNumber: 0, columnNumber: 0 }, children });
  const nodes = [node(1, '(root)', '', [2, 5]), node(2, 'frame', 'http://x/src/render/app.js', [3]), node(3, 'detail', 'http://x/src/flight/render.js', [4]), node(4, 'inner', 'http://x/src/flight/render.js'), node(5, 'timer', 'http://x/src/other.js')];
  const profile = { nodes, startTime: 0, endTime: 1000, samples: [4, 4, 3, 5, 5, 5], timeDeltas: [1000, 1000, 1000, 1000, 1000, 1000] };
  const f = join(mkdtempSync(join(tmpdir(), 'prof-')), 'p.cpuprofile');
  writeFileSync(f, JSON.stringify(profile));
  const run = (...a) => spawnSync(process.execPath, ['tools/profile-summary.mjs', f, ...a], { encoding: 'utf8', cwd: new URL('..', import.meta.url).pathname }).stdout;
  const game = run('--frame-only', '--game');
  assert.match(game, /total 3 ms/, 'only the three samples under the game\'s frame');
  assert.match(game, /inner/);
  assert.doesNotMatch(game, /timer/);
  assert.match(run('--frame-only'), /total 0 ms/, 'the benchmark\'s own frame is not in this profile');
});

// ───────── the Beetle's parts posed by the card ─────────
const view = { W: 320, H: 180, FOCAL: 160 / Math.tan(0.6) };
const roverAt = (c) => ({ id: 'rover', mesh: 'rover', p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], roverKit: 'empty', roverUtility: 'survey', bt: btOf(c, 0, {}) });
const sceneOf = (m) => planScene(new ModelStore(), { cam: { p: [0.006, 0, 0.0025], f: [-1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, t: 0, scene: {} }, { view, models: [m], M, stations: [], rockShapes: null });

test('the Beetle\'s moving parts are posed by the card: nothing is baked or sent when a wheel\'s travel moves, one row of poses is', async () => {
  await loadBeetle();
  setBeetleXf(true);
  assert.ok(BT.xf, 'on by default');
  const rest = sceneOf(roverAt({ wheelSteer: 0, speedRover: 0, lights: true, wheelTravel: [0, 0, 0, 0, 0, 0] }));
  assert.equal(rest.dyn.length, 0);
  assert.equal(rest.xf, null, 'at rest no row');
  const moved = sceneOf(roverAt({ wheelSteer: 0.2, speedRover: 0, lights: true, wheelTravel: [0.05, -0.03, 0.04, 0.02, -0.06, 0.03] }));
  assert.equal(moved.dyn.length, 0, 'no posed polygon is streamed');
  assert.ok(moved.xf && moved.xf.length === 1, 'one row of poses for the rover (its glass and cabin share it)');
  const near = moved.draws.find((d) => d.entry.id.startsWith('bt:near#'));
  assert.ok(near, 'the full level is drawn');
  assert.equal(moved.inst[instAt(near.first) + 43], 1, 'its instance names the row (1 up)');
  assert.equal(moved.inst[instAt(near.first) + 4 * 8 + 2], 0, 'no group is masked out of the static draw');
});

test('a part\'s row is its rig\'s map, a polygon carries its part\'s number, and the shader\'s sums pose the corners as posePoly does', async () => {
  await loadBeetle();
  const model = beetleModel(), st = restState();
  st.travel = [0.05, -0.03, 0.04, 0.02, -0.06, 0.03]; st.door_port = 0.7; st.steer = 0.2;
  const rig = rigOf(model, st), row = xfRow({ map: rig.map, ids: model.partIds });
  const polys = beetlePolys({ level: 'near' });
  const store = new ModelStore(), entry = store.mesh('x', polys), flags = (i) => entry.table[recordAt(i) + 27];
  let checked = 0, moved = 0;
  for (let i = 0; i < polys.length; i += 37) {
    const p = polys[i];
    if (!p.grp) { assert.equal(p.xf, undefined, 'a polygon of no moving part has no number'); assert.equal(flags(i) & FLAG.XF, 0); continue; }
    assert.ok(p.xf >= 1 && p.xf <= model.partIds.size, `${p.part}: its number ${p.xf}`);
    assert.ok(flags(i) & FLAG.XF, 'the record is flagged');
    assert.equal(entry.table[recordAt(i) + 34], p.xf, 'and carries the number in the texel origin\'s slot');
    const o = (p.xf - 1) * 12, q = posePoly(p, rig) || p;
    p.pts.forEach((v, j) => {
      const w = [0, 1, 2].map((a) => row[o + a * 4] * v[0] + row[o + a * 4 + 1] * v[1] + row[o + a * 4 + 2] * v[2] + row[o + a * 4 + 3]);
      for (let a = 0; a < 3; a++) assert.ok(Math.abs(w[a] - q.pts[j][a]) < 1e-5, `${p.part} corner ${j}`);
    });
    const nrm = [0, 1, 2].map((a) => row[o + a * 4] * p.n[0] + row[o + a * 4 + 1] * p.n[1] + row[o + a * 4 + 2] * p.n[2]);
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(nrm[a] - q.n[a]) < 1e-5, 'the normal');
    checked++; if (rig.map.has(p.part)) moved++;
  }
  assert.ok(checked > 100 && moved > 20, `${checked} polygons checked, ${moved} of them on moved parts`);
  // (a part the rig did not move: the identity)
  const rest = xfRow({ map: new Map(), ids: model.partIds });
  assert.deepEqual(Array.from(rest.slice(0, 12)), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  assert.ok(MODELS_VS.includes('uniform sampler2D uXf;') && MODELS_VS.includes('F_XF'), 'the vertex shader reads the table');
  // (?btxf=0: the processor poses them, as it did: a posed polygon is { xf: { p, A } } in the dynamic stream, the groups masked out of the static draw)
  setBeetleXf(false);
  try { const dyn = sceneOf(roverAt({ wheelSteer: 0.2, speedRover: 0, lights: true, wheelTravel: [0.05, -0.03, 0.04, 0.02, -0.06, 0.03] })); assert.ok(dyn.dyn.length > 1000 && dyn.xf === null); } finally { setBeetleXf(true); }
});

// ───────── the ground's frame records ─────────
test('a ring\'s frame records are left where they are while the eye has moved less than a quarter percent of the ring\'s distance, and made again past it', async () => {
  const shot = (await groundShots(data)).find((x) => x.name === 'groundRace'), o = shot.opts(false), R = new SpaceRenderer(), near = R.groundBody(o), body = near.body;
  const eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB), grids = groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb))), tex = bodyTexture(body.b, o.scene.texSeed);
  const pow2 = (v) => 2 ** Math.round(Math.log2(v)), Rm = body.R * 1000, Tmax = pow2(grids.at(-1).g * 4000), u0 = Math.floor((grids[0].cu * Rm) / Tmax) * Tmax, w0 = Math.floor((grids[0].cv * Rm) / Tmax) * Tmax;
  const vxOf = (g, d) => { const n = g.n, vx = new Float64Array(n * n * 3); for (let i = 0; i < n * n; i++) for (let k = 0; k < 3; k++) vx[i * 3 + k] = (g.pos[i * 3 + k] - eyeB[k]) * 1000 - d[k]; return vx; };
  const g = grids.at(-1), mk = () => staticTris(body, tex, g, near.alt, [120, 100, 90]), tile = pow2(g.g * 4000), view = { focal: 222 }, origin = { Rm, u0, w0 };
  const S = mk(), out = new Float32Array(TRIS * DYN_TEXELS * 4), vx0 = vxOf(g, [0, 0, 0]);
  const n0 = frameRecords(body, g, S, vx0, view, origin, tile, out, 0), first = Float32Array.from(out);
  assert.ok(n0 > 0);
  assert.equal(frameRecords(body, g, S, vxOf(g, [0, 0, 0]), view, origin, tile, out, 0), n0, 'the eye where it was');
  let near2 = Infinity; for (let i = 0; i < vx0.length; i += 3) near2 = Math.min(near2, vx0[i] ** 2 + vx0[i + 1] ** 2 + vx0[i + 2] ** 2);
  const hold = Math.sqrt(near2) * HOLD_K;
  out.fill(7);
  assert.equal(frameRecords(body, g, S, vxOf(g, [hold * 0.5, 0, 0]), view, origin, tile, out, 0), n0, 'a move under the hold: the same count');
  assert.ok(out.every((v) => v === 7), 'and the records untouched');
  const far = [hold * 40, hold * 10, 0], moved = vxOf(g, far);
  out.fill(0);
  const again = frameRecords(body, g, S, moved, view, origin, tile, out, 0), fresh = new Float32Array(out.length), want = frameRecords(body, g, mk(), moved, view, origin, tile, fresh, 0);
  assert.equal(again, want);
  assert.deepEqual(Array.from(out), Array.from(fresh), 'past the hold: made again, the records a fresh ring\'s are');
  assert.notDeepEqual(Array.from(first), Array.from(out), 'and they moved');
  const mixed = out;
  // (another ring in the same rows of the table: the records are its)
  const S2 = mk(); const out2 = out; frameRecords(body, g, S2, moved, view, origin, tile, out2, 0);
  const noise = vxOf(g, [far[0] + hold * 0.1, far[1], 0]);
  out2.fill(5);
  frameRecords(body, g, S, noise, view, origin, tile, out2, 0);
  assert.ok(out2.some((v) => v !== 5), 'a ring whose rows were written by another is made again');
});
