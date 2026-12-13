// The Milky Way's galaxy map, its pure parts (src/flight/galview.js): the zoom tiers that say which stars show, the
// fixed budget chosen from them and the stars never culled, the grid in powers of ten, where names are written, the
// focus kept near the galaxy, the flight across the map, the landmarks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { MW1_REGIONS } from '../src/space/ports.js';
import { ARMS, MW, starsInCube } from '../src/space/milkyway.js';
import {
  mapView, project, microTier, starAlpha, cubesInView, pickBudget, starField, exemptIds, BUDGET, gridTiers, gridPlaneZ,
  focusFor, labelAlpha, stemAlpha, macroAlpha, clampFocus, FOCUS_R, MAP_FAR_MW, flyPlan, flyAt, landmarks, DEFAULT_YAW, DEFAULT_PITCH,
} from '../src/flight/galview.js';

const size = { w: 426, h: 240 };
const cam = (dist, extra = {}) => ({ focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, dist, ...extra });
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

test('the map zooms out to 140,000 ly, opens looking toward the core, and its focus stays within 75,000 ly of it', () => {
  assert.equal(MAP_FAR_MW, 140000);
  const v = mapView(cam(26), size);
  assert.ok(v.f[0] > 0.8 && Math.abs(v.f[1]) < 1e-9, 'forward is toward the core (+x)');
  assert.ok(v.f[2] < 0, 'tipped down over the plane');
  const q = project(v, [0, 0, 0]);
  assert.ok(near(q.x, v.cx, 1e-6) && near(q.y, v.cy, 1e-6), 'the focus is in the middle of the view');
  const far = clampFocus([MW.core[0] - 120000, 30000, 0]);
  assert.ok(near(Math.hypot(far[0] - MW.core[0], far[1], far[2]), FOCUS_R, 1e-6));
  assert.deepEqual(clampFocus([100, 200, 3]), [100, 200, 3]);
});

test('the zoom tiers: a cube of ±75 ly round the grid center close in, a frustum in front of the camera farther out', () => {
  assert.equal(microTier(20).wCube, 1);
  assert.equal(microTier(100).wCube, 0);
  assert.equal(microTier(100).depth, 150);
  assert.equal(microTier(150).depth, 150);
  assert.equal(microTier(500).depth, 200);
  assert.equal(microTier(140000).depth, 200);
  let last = 150;
  for (let d = 150; d <= 500; d += 10) { const z = microTier(d).depth; assert.ok(z >= last - 1e-9 && z <= 200); last = z; }
  // the cube: in at its middle, out past its faces, faded at them
  const v20 = mapView(cam(20), size), t20 = microTier(20);
  assert.equal(starAlpha(v20, t20, [0, 0, 0]), 1);
  assert.equal(starAlpha(v20, t20, [60, -40, 30]), 1);
  assert.ok(starAlpha(v20, t20, [72, 0, 0]) > 0 && starAlpha(v20, t20, [72, 0, 0]) < 1);
  assert.equal(starAlpha(v20, t20, [76, 0, 0]), 0);
  // the frustum at 100 ly: 150 ly deep from the camera (50 past the center), held within 30 ly of the plane
  const v = mapView(cam(100), size), t = microTier(100), at = (k) => v.C.map((c, i) => c + v.f[i] * k);
  assert.equal(starAlpha(v, t, [0, 0, 0]), 1, 'the grid center is in');
  const past = at(160);
  assert.equal(starAlpha(v, t, past), 0, 'past 150 ly from the camera is out');
  assert.equal(starAlpha(v, t, [0, 0, 700]), 0, '700 ly off the plane is out'); // (was 40 ly: the frustum is held within the disk's own thickness now, not 30 ly of the grid)
  // at 150 ly zoom it ends exactly at the grid center
  const v150 = mapView(cam(150), size), t150 = microTier(150);
  assert.equal(starAlpha(v150, t150, [0, 0, 0]), 0);
  assert.ok(starAlpha(v150, t150, v150.C.map((c, i) => c + v150.f[i] * 120)) > 0.9, 'in front of the center it is in');
  // the tiers cross-fade without a seam
  for (let d = 60; d < 100; d += 0.5) assert.ok(Math.abs(microTier(d + 0.5).wCube - microTier(d).wCube) < 0.06);
});

test('the cubes a view reaches: round the center close in, nearest first; none when the frustum cannot reach the plane', () => {
  const v = mapView(cam(20), size), cubes = cubesInView(v, microTier(20));
  assert.ok(cubes.length > 500 && cubes.length <= 1000);
  const c0 = cubes[0].map((c) => (c + 0.5) * MW.cubeLy);
  assert.ok(Math.hypot(...c0) < 20, 'the center cube first');
  // zoomed far out the camera is thousands of ly over the plane: the 200 ly frustum holds no stars of the slab
  assert.equal(cubesInView(mapView(cam(10000), size), microTier(10000)).length, 0);
  // seen edge-on it does: the foreground stars between the camera and the center
  const edge = mapView(cam(1000, { pitch: 0.02 }), size);
  assert.ok(cubesInView(edge, microTier(1000)).length > 0);
});

test('the budget: the best by priority, no more than asked; the stars near the center always among them', () => {
  const cands = Array.from({ length: 5000 }, (_, i) => ({ i })), pri = cands.map((c) => ((c.i * 7919) % 5000) / 5000);
  const got = pickBudget(cands, pri, 300);
  assert.equal(got.length, 300);
  const th = [...pri].sort((a, b) => b - a)[299];
  assert.ok(got.every((c) => pri[c.i] >= th));
  assert.equal(pickBudget(cands.slice(0, 10), pri.slice(0, 10).map(() => 1), 300).length, 10);
  assert.equal(pickBudget(cands.slice(0, 10), pri.slice(0, 10).map(() => 0), 300).length, 0, 'none out of the volume');
  // the real field round Sol at 20 ly: loaded a few cubes at a time, then chosen to the budget
  const f = starField(MW1_SEED, data.space), v = mapView(cam(20), size), t = microTier(20);
  let chosen = [];
  for (let i = 0; i < 400 && (i < 2 || !f.complete); i++) chosen = f.update(v, t, { genMs: 50 });
  chosen = f.update(v, t);
  assert.ok(f.complete);
  assert.ok(chosen.length > 2000 && chosen.length <= BUDGET, `${chosen.length}`);
  const ids = new Set(chosen.map((s) => s.id));
  for (let x = -1; x <= 0; x++) for (let y = -1; y <= 0; y++) for (let z = -1; z <= 0; z++) {
    for (const s of starsInCube(MW1_SEED, x, y, z, data.space)) if (Math.hypot(...s.pos) < 12) assert.ok(ids.has(s.id), `${s.id} near the center`);
  }
  assert.ok(ids.has('real:sirius'), 'a bright real star a little farther out');
});

test('never culled: Sol, the pick, the jump target, the route stops (and Sagittarius A*), not where you are', () => {
  const ids = exemptIds({ hereId: 'mw1:1.2.0.3', selId: 'mw1:5.5.0.1', jumpId: 'real:barnard', route: { stops: [{ id: 'real:barnard' }, { id: 'mw1:9.9.0.2' }, { id: 'mw1:1.2.0.3' }] } });
  assert.deepEqual(ids, ['real:sol', 'real:sagittarius-a', 'mw1:5.5.0.1', 'real:barnard', 'mw1:9.9.0.2']);
  assert.deepEqual(exemptIds({ hereId: 'real:sol' }), ['real:sagittarius-a']);
  // at 140,000 ly the budget holds nothing of the galaxy's own; the exempt ones are what's pickable
  const f = starField(MW1_SEED, data.space), v = mapView(cam(140000), size);
  assert.equal(f.update(v, microTier(140000)).length, 0);
});

test('the grid in powers of ten: 10/1, 100/10, 1,000/100, then 10,000/1,000 held and faint; no jumps, lines capped', () => {
  const tiers = (d) => { const g = gridTiers(d), maj = g.filter((x) => x.major).sort((a, b) => b.a - a.a)[0]; return [maj.s, Math.min(...g.map((x) => x.s))]; };
  assert.deepEqual(tiers(10), [10, 1]);
  assert.deepEqual(tiers(200), [100, 10]);
  assert.deepEqual(tiers(2000), [1000, 100]);
  assert.deepEqual(tiers(8000), [10000, 1000]);
  assert.equal(tiers(140000)[0], 10000);
  const a10k = (d) => (gridTiers(d).find((g) => g.s === 10000) || { a: 0 }).a;
  assert.ok(a10k(140000) > 0.05 && a10k(140000) < a10k(10000), 'faint, but there, out to the farthest zoom');
  // each spacing's brightness changes smoothly with the zoom (1% steps), and no set has more than 55 lines a side
  let prev = null;
  for (let d = 5; d <= 140000; d *= 1.01) {
    const g = new Map(gridTiers(d).map((x) => [x.s, x.a]));
    if (prev) for (const s of new Set([...g.keys(), ...prev.keys()])) assert.ok(Math.abs((g.get(s) || 0) - (prev.get(s) || 0)) < 0.05, `spacing ${s} at ${Math.round(d)} ly`);
    for (const x of gridTiers(d)) assert.ok(x.ext / x.s <= 55 + 1e-9);
    prev = g;
  }
  // close in, the spec's extents: majors to 50 ly, minors 5 more
  const g20 = gridTiers(20);
  assert.equal(g20.find((x) => x.s === 1).ext, 55);
});

test('the grid sits 1 ly under a picked star (Sol on it) and relaxes to the galactic plane zoomed out', () => {
  assert.deepEqual(focusFor([10, 20, 30]), [10, 20, 30]); // (the focus on the star now; the grid's 1 ly under it is mapView's)
  assert.deepEqual(focusFor([0, 0, 0], true), [0, 0, 0]);
  assert.equal(gridPlaneZ(29, 50), 29);
  assert.equal(gridPlaneZ(29, 1000), 29);
  assert.equal(gridPlaneZ(29, 3000), 0);
  assert.ok(gridPlaneZ(29, 2000) > 0 && gridPlaneZ(29, 2000) < 29);
  const v = mapView({ focus: [5, 5, 29], yaw: 0, pitch: 0.5, dist: 140000 }, size);
  assert.equal(v.planeZ, 0);
  assert.deepEqual(v.center, [5, 5, 0]);
});

test('names: within 10 ly of the center at 50 ly, a 20 ly cylinder ±5 ly at 30 and closer, none farther out; stems at 25', () => {
  const c = [0, 0, 0];
  assert.ok(labelAlpha(50, [6, 0, 0], c, 0) > 0.99);
  assert.equal(labelAlpha(50, [15, 0, 0], c, 0), 0);
  assert.ok(labelAlpha(30, [16, 0, 3], c, 0) > 0.9);
  assert.equal(labelAlpha(30, [25, 0, 0], c, 0), 0);
  assert.equal(labelAlpha(30, [10, 0, 7], c, 0), 0, 'too far off the plane');
  assert.equal(labelAlpha(20, [10, 0, 7], c, 0), 0);
  assert.equal(labelAlpha(60, [1, 0, 0], c, 0), 0);
  assert.equal(stemAlpha(40, 10), 0); // (explicit 10 ly: the default is 50 now) // (was 25: the stem radius setting now sets the reach, 40 ly at the default 10 ly radius)
  assert.equal(stemAlpha(20), 1);
  assert.ok(macroAlpha(100) < 0.2 && macroAlpha(1000) === 1);
});

test('a flight to somewhere far: out, over and in, ending exactly there', () => {
  const P = flyPlan([0, 0, 0], 26, [26000, 0, -1], 26);
  const a = flyAt(P, 0), mid = flyAt(P, P.T / 2), end = flyAt(P, P.T + 1);
  assert.deepEqual(a.focus, [0, 0, 0]); assert.ok(near(a.dist, 26, 1e-6));
  assert.ok(mid.dist > 20000, 'zoomed out to take in the way');
  assert.deepEqual(end.focus, [26000, 0, -1]); assert.ok(near(end.dist, 26, 1e-6)); assert.ok(end.done);
});

test('the landmarks: Sol, Sagittarius A*, every arm by name, every settled region', () => {
  const L = landmarks(MW1_REGIONS);
  assert.ok(L.some((m) => m.id === 'real:sol') && L.some((m) => m.id === 'real:sagittarius-a'));
  for (const A of ARMS) assert.ok(L.some((m) => m.kind === 'arm' && m.name === A.name), A.name);
  for (const r of MW1_REGIONS) assert.ok(L.some((m) => m.kind === 'region' && m.name === r.name), r.name);
  for (const m of L.filter((x) => x.kind === 'arm')) assert.ok(Math.hypot(m.pos[0] - MW.core[0], m.pos[1]) < MW.radius);
});
