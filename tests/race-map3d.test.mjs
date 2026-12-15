// The race's 3D minimap (src/flight/racemap3d.js): the projection is plain numbers and the same every time, the camera eases to the heading the same at any frame rate and tilts more for a track that climbs,
// AUTO picks 3D where a track's height, a fork or a crossover needs it and 2D where it does not (the setting and a track's own request win), the box is the 2D map's own and clear of the rest of the HUD,
// and it draws inside that box, in a fit view and a follow view, with branches, jumps and rivals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { MAP3, project3, view3, newCam3, stepCam3, wantsMap3d, chooseMapView, heightOf, drawRaceMap3d } from '../src/flight/racemap3d.js';
import { mapRect } from '../src/flight/racemap.js';
import { layout, drawSpeederHud } from '../src/flight/speederhud.js';

/** A synthetic track: a ring of n points r m round, its height from h(i), and what is asked of it. */
function ring(n, r, h, extra = {}) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, g: h(i), hd: a + Math.PI / 2, s: i * 20 }); }
  return { kind: 'circuit', pts, gates: [{ k: 0, x: r, y: 0, hd: Math.PI / 2, g: h(0) }], length: n * 20, ...extra };
}
const rec = () => { const calls = []; return { calls, fillStyle: '', fillRect(x, y, w, h) { calls.push([x, y, w, h]); }, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} }; };

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const built = trackFromSpec(scene, { kind: 'built', seed: 'm3', baseId: scene.bases[0].id });

test('the projection is deterministic and puts things where a tilted map does: ahead is up, right is right, higher is higher, farther is farther', () => {
  const tr = ring(80, 800, () => 0), v = view3({ track: tr, me: { x: 0, y: 0, psi: 0 } }, 60, 60, { yaw: 0, elev: 1 });
  const a = project3(v, 100, 0, 0), b = project3(v, 100, 0, 0);
  assert.deepEqual(a, b);
  const o = project3(v, v.x0, v.y0, v.z0), ahead = project3(v, v.x0 + 200, v.y0, v.z0), right = project3(v, v.x0, v.y0 - 200, v.z0), up = project3(v, v.x0, v.y0, v.z0 + 50);
  assert.ok(ahead[1] < o[1] && Math.abs(ahead[0] - o[0]) < 1e-6, 'heading up the frame');
  assert.ok(right[0] > o[0] && Math.abs(right[1] - o[1]) < 1e-6, 'starboard to the right');
  assert.ok(up[1] < o[1], 'higher is higher on the frame');
  assert.ok(ahead[2] > o[2] && up[2] < o[2], 'depth: ahead is farther, higher is nearer');
  // (north up, east right when heading is east... the heading is the frame's up)
  const east = view3({ track: tr, me: { x: 0, y: 0, psi: Math.PI / 2 } }, 60, 60, { yaw: Math.PI / 2, elev: 1 }), n = project3(east, east.x0, east.y0 + 200, east.z0), c = project3(east, east.x0, east.y0, east.z0);
  assert.ok(n[1] < c[1], 'heading north: north is up');
});

test('the camera follows the heading smoothly, the same at any frame rate, by the short way round; a track that climbs is seen more from the side', () => {
  const flat = ring(80, 800, () => 0), tall = ring(80, 800, (i) => 80 + 60 * Math.sin(i / 8));
  const run = (dt, secs, tr, psi0, psi1) => { const c = newCam3(); stepCam3(c, 0, { psi: psi0 }, tr, false); for (let t = 0; t < secs - 1e-9; t += dt) stepCam3(c, dt, { psi: psi1 }, tr, false); return c; };
  const A = run(1 / 60, 1, flat, 0, 1), B = run(1 / 30, 1, flat, 0, 1), C = run(1 / 240, 1, flat, 0, 1);
  assert.ok(Math.abs(A.yaw - B.yaw) < 1e-9 && Math.abs(A.yaw - C.yaw) < 1e-9, 'the same after a second at 30, 60 and 240 steps a second');
  assert.ok(A.yaw > 0.1 && A.yaw < 0.98, `eased, not snapped: ${A.yaw}`);
  const W = run(1 / 60, 0.2, flat, 3.0, -3.0);
  assert.ok(Math.abs(Math.atan2(Math.sin(W.yaw - 3.0), Math.cos(W.yaw - 3.0))) < 0.8 && W.yaw > 3.0, 'through pi, not the long way round');
  const done = run(1 / 60, 8, flat, 0, 1);
  assert.ok(Math.abs(done.yaw - 1) < 0.01, 'and it arrives');
  assert.ok(run(1 / 60, 3, tall, 0, 0).elev < run(1 / 60, 3, flat, 0, 0).elev - 0.2, 'more tilt for the track that climbs');
  assert.ok(run(1 / 60, 3, tall, 0, 0).elev >= (MAP3.elev.steep - 8) * Math.PI / 180);
  const frame = (tr) => { const hs = heightOf(tr); return view3({ track: tr, me: { x: 0, y: 0, psi: 0 } }, 60, 60, { yaw: 0, elev: 0.9 }).zk; };
  assert.ok(frame(tall) >= 1 && frame(tall) <= MAP3.exag.max && frame(flat) <= MAP3.exag.max, 'the heights stretched, within the limit');
});

test('AUTO: 3D for a track with height, a fork or a crossover; 2D for a flat loop; the setting and the track\'s own request win', () => {
  const flat = ring(80, 800, (i) => 3 * Math.sin(i / 9)), hilly = ring(80, 800, (i) => 60 * Math.sin(i / 9)), forked = ring(80, 800, () => 0, { branches: [{ pts: [{ x: 0, y: 0, g: 0 }, { x: 10, y: 10, g: 0 }] }] });
  assert.equal(chooseMapView('auto', flat), '2d');
  assert.equal(chooseMapView('auto', hilly), '3d');
  assert.equal(chooseMapView('auto', forked), '3d');
  // a figure of eight: the line crosses itself over a bridge 90 m up
  const eight = []; for (let i = 0; i < 100; i++) { const a = (i / 100) * Math.PI * 2; eight.push({ x: Math.sin(a) * 600, y: Math.sin(a) * Math.cos(a) * 600, g: i > 25 && i < 75 ? 90 : 0, hd: 0, s: i * 20 }); }
  assert.ok(heightOf({ kind: 'circuit', pts: eight, gates: [] }).over >= MAP3.needOver);
  assert.equal(chooseMapView('auto', { kind: 'circuit', pts: eight, gates: [] }), '3d');
  assert.equal(chooseMapView('auto', { ...flat, map3d: true }), '3d', 'a track asks for it');
  assert.equal(chooseMapView('auto', { ...hilly, map3d: false }), '2d', 'or against');
  assert.equal(chooseMapView('2d', hilly), '2d'); assert.equal(chooseMapView('3d', flat), '3d');
  assert.equal(wantsMap3d(built), true, 'the built track: its height, its jump, its fork');
  assert.equal(chooseMapView('auto', built), '3d');
});

test('the box is the 2D map\'s own and no HUD part overlaps it, at 320x180 and on taller layers; the 3D map draws inside it', () => {
  for (const [W, H] of [[320, 180], [457, 257], [640, 360]]) {
    const L = layout(W, H), R = mapRect(W, H);
    assert.deepEqual(L.map, R);
    for (const k of ['place', 'clock', 'split', 'arrow', 'board', 'speed', 'hull', 'drift']) {
      const b = L[k], hit = R.x < b.x + b.w && b.x < R.x + R.w && R.y < b.y + b.h && b.y < R.y + R.h;
      assert.ok(!hit, `${k} clear of the map at ${W}x${H}`);
    }
    const s = built.pts[40], c = rec(), cam = newCam3();
    stepCam3(cam, 0, { psi: s.hd }, built, true);
    const g = built.gates[2];
    drawRaceMap3d(c, { track: built, me: { x: s.x, y: s.y, z: s.z, g: s.g, psi: s.hd }, rivals: [{ x: built.pts[44].x, y: built.pts[44].y, z: built.pts[44].z, c: [60, 170, 255] }], next: g.k, done: 1, cam3: cam }, R, 1.3);
    assert.ok(c.calls.length > 100, 'drawn');
    for (const [x, y, w, h] of c.calls) assert.ok(x >= R.x - 1.01 && y >= R.y - 1.01 && x + w <= R.x + R.w + 1.01 && y + h <= R.y + R.h + 1.01, `inside the frame: ${x},${y},${w},${h}`);
  }
});

test('it draws a fit view of a loop and a follow view of a long run, with and without the camera, on a flat track and on the built one, without error', () => {
  const R = mapRect(320, 180);
  const run = { kind: 'p2p', pts: Array.from({ length: 400 }, (_, i) => ({ x: i * 20, y: Math.sin(i / 20) * 300, z: i * 0.3, g: i * 0.3, hd: 0.1, s: i * 20 })), gates: [{ k: 0, x: 4000, y: 100, hd: 0, g: 1 }], length: 8000 };
  for (const tr of [ring(60, 700, () => 0), run, built]) {
    const p = tr.pts[Math.floor(tr.pts.length / 3)], c = rec();
    drawRaceMap3d(c, { track: tr, me: { x: p.x, y: p.y, psi: p.hd || 0 }, rivals: [], next: 0 }, R, 0);
    assert.ok(c.calls.length > 20);
  }
  const v = view3({ track: run, me: { x: 1000, y: 0, psi: 0, z: 0 } }, R.w, R.h, { yaw: 0, elev: 0.8 });
  assert.equal(v.fit, false, 'a long run is followed in a window');
  assert.equal(view3({ track: built, me: { x: 0, y: 0, psi: 0 } }, R.w, R.h, { yaw: 0, elev: 0.8 }).fit, true);
  // the HUD draws it from the data the session gives
  const h = { phase: 'run', t: 9, now: 5, speed: 100, boost: 1, hull: 1, place: 1, of: 2, lap: 1, laps: 2, gate: 1, gates: 3, kind: 'circuit', board: [], map: { track: built, me: { x: built.pts[5].x, y: built.pts[5].y, psi: 0, z: built.pts[5].z, g: built.pts[5].g }, rivals: [], next: 1, view: '3d', cam3: newCam3() } };
  const c = rec(); drawSpeederHud(c, h, 320, 180);
  assert.ok(c.calls.length > 50);
});
