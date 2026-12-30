// The speeder's racing HUD, model and controls: the HUD's parts don't overlap at 320x180 or on a taller layer, it draws every phase without
// error, the HUD dispatch gives the speeder its own, the model is a handful of flat panels with thruster lamps, and the controller and key
// bindings exist, are in the help, and don't clash with each other or the rover's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layout, drawSpeederHud, placeName } from '../src/flight/speederhud.js';
import { styleOf, drawHudAny } from '../src/flight/hudstyles/index.js';
import { speederMesh, gateMesh, pylonMesh, chevronMesh, isSpeedMesh, speedMeshOf, TINTS } from '../src/flight/speedermesh.js';
import { ACTIONS, AXES, KEY_ACTIONS, KEY_DEFAULTS, PLACES, helpFor, conflicts } from '../src/ui/controls.js';

const ctx = () => { const calls = []; const c = { calls, fillStyle: '', fillRect(x, y, w, h) { calls.push([x, y, w, h]); }, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} }; return c; };
const hud = (o = {}) => ({ phase: 'run', t: 83.4, now: 5, speed: 148, boost: 0.6, boosting: false, drifting: false, hull: 0.8, place: 2, of: 6, lap: 2, laps: 3, gate: 4, gates: 9, kind: 'circuit', practice: false, finished: null, split: -0.42, splitAge: 1, best: { total: 200 }, gateBearing: 0.3, gateDist: 640, board: [1, 2, 3, 4, 5, 6].map((i) => ({ name: `RIVAL${i}`, place: i, you: i === 2 })), ahead: { name: 'Dov Marsh', gap: 24 }, msg: null, crash: 0, miniT: 0, ...o });

test('the HUD\'s parts sit apart on 320x180 and on a taller layer', () => {
  for (const [W, H] of [[320, 180], [457, 257], [640, 360]]) {
    const L = layout(W, H), keys = ['place', 'clock', 'split', 'arrow', 'board', 'speed', 'hull', 'drift'];
    for (const k of keys) { const r = L[k]; assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${k} on the layer at ${W}x${H}`); }
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = L[keys[i]], b = L[keys[j]];
      const hit = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!hit, `${keys[i]} and ${keys[j]} overlap at ${W}x${H}`);
    }
  }
});

test('it draws the grid, a race, a drift, a crash, the finish and the time trial, without error, all on the layer', () => {
  for (const o of [{ phase: 'grid', count: 3, t: -3, gateBearing: null }, { phase: 'grid', count: 1 }, { go: true }, {}, { drifting: true, driftT: 0.5 }, { miniT: 0.5 }, { crash: 1.2 }, { msg: { t: 5, text: 'LAP 2 1:05.20' }, now: 5.5 }, { practice: true, kind: 'p2p' },
    { finished: 201.4, phase: 'done', bestLap: 66.2, record: true, result: { place: 1, prize: 2160 } }, { finished: 301, phase: 'done', result: { place: 5, prize: 0 } }, { finished: 400, phase: 'done', practice: true, result: {} }, { finished: 1, result: { dnf: true, place: 6 } }]) {
    const c = ctx();
    drawSpeederHud(c, hud(o), 320, 180);
    assert.ok(c.calls.length > 5);
    for (const [x, y, w, h] of c.calls) assert.ok(x >= -2 && y >= -2 && x + w <= 322 + 400 && y + h <= 182 + 400, 'drawn near the layer'); // (the scaled text is drawn through the transform, not counted)
  }
  drawSpeederHud(ctx(), null);
  assert.equal(placeName(1), '1ST'); assert.equal(placeName(3), '3RD'); assert.equal(placeName(6), '6TH');
});

test('the HUD dispatch gives a speeder its own, in any style; a ship is as it was', () => {
  const craft = { kind: 'speeder' };
  for (const st of ['classic', 'console', 'visor', 'cluster', 'halo']) assert.equal(styleOf({ craft }, st), 'speeder');
  const c = ctx();
  assert.equal(drawHudAny(c, { craft, race: hud() }), 'speeder');
  assert.equal(styleOf({ craft: { kind: 'rover' } }, 'console'), 'classic');
  assert.equal(styleOf({ craft: { kind: 'ship', mode: 'normal' } }, 'console'), 'console');
});

test('the model: a few dozen flat panels, thruster lamps for the plumes, a glow under it, and a color each for the racers', () => {
  const m = speederMesh(0);
  assert.ok(m.length > 40 && m.length < 260, `${m.length} panels`);
  for (const q of m) { assert.ok(q.pts.length >= 3 && q.pts.length <= 6 && q.c.length === 3 && q.pts.every((p) => p.length === 3 && p.every(Number.isFinite))); }
  const thr = m.filter((q) => q.tag === 'thrust');
  assert.equal(thr.length, 2, 'two thrusters');
  assert.ok(thr.every((q) => q.n[0] < 0 && q.kind === 'lamp'), 'facing astern');
  assert.ok(m.some((q) => q.tag === 'glow' && q.n[2] < 0), 'a glow under the pads');
  assert.ok(m.some((q) => q.kind === 'glass'), 'a canopy');
  const xs = m.flatMap((q) => q.pts.map((p) => p[0])), ys = m.flatMap((q) => q.pts.map((p) => p[1])), zs = m.flatMap((q) => q.pts.map((p) => p[2]));
  assert.ok(Math.max(...xs) - Math.min(...xs) > 7 && Math.max(...xs) - Math.min(...xs) < 10, 'a few meters long');
  assert.ok(Math.max(...ys) - Math.min(...ys) > 4 && Math.max(...zs) - Math.min(...zs) < 3, 'wide and flat: a tile');
  assert.equal(speederMesh(0), speederMesh(0), 'cached');
  assert.notEqual(speederMesh(1), speederMesh(0));
  assert.ok(TINTS.length >= 6);
  // the track's things
  assert.ok(gateMesh('next').some((q) => q.kind === 'lamp') && gateMesh('start', 4).length > gateMesh('far').length);
  assert.notDeepEqual(gateMesh('start', 1).map((q) => q.c), gateMesh('start', 4).map((q) => q.c), 'the start lights');
  assert.ok(pylonMesh(1).length < 30 && pylonMesh(-1) !== pylonMesh(1));
  assert.equal(chevronMesh().length, 2);
  assert.ok(isSpeedMesh({ mesh: 'gate' }) && !isSpeedMesh({ mesh: 'ship' }));
  assert.equal(speedMeshOf({ mesh: 'pylon', side: 1 }), pylonMesh(1));
});

test('the controls: a SPEEDER place with the stick, the triggers, A boost, B drift, Y the camera, and keys; in the help; no clashes', () => {
  assert.ok(PLACES.some(([id]) => id === 'speeder'));
  const A = (id) => ACTIONS.find((a) => a.id === id);
  assert.ok(A('speeder.boost').hold && A('speeder.drift').hold);
  assert.equal(A('speeder.boost').def.b, 0, 'A boosts'); assert.equal(A('speeder.drift').def.b, 1, 'B drifts'); assert.equal(A('speeder.camera').def.b, 3, 'Y the camera');
  const ax = (id) => AXES.find((a) => a.id === id);
  assert.equal(ax('speeder.steer').def, 'LX'); assert.equal(ax('speeder.throttle').def, 'RT'); assert.equal(ax('speeder.brake').def, 'LT');
  const keys = KEY_ACTIONS.filter((k) => k.place === 'speeder');
  assert.equal(keys.length, 6); // (was 4: the submersible racer's nose up and down keys, E and Q, joined the place: tests/underwater-nav.test.mjs)
  assert.deepEqual(keys.map((k) => k.keys[0]), ['w', 's', 'a', 'd', 'e', 'q']); // (E and Q added for the submersible, as above)
  // within the place, no two functions share a button or a key
  const mine = ACTIONS.filter((a) => a.place === 'speeder'), seenB = new Set(), seenK = new Set();
  for (const a of mine) { const key = JSON.stringify(a.def); assert.ok(!seenB.has(key), `${a.id} shares a button`); seenB.add(key); for (const k of KEY_DEFAULTS[a.id] || []) { assert.ok(!seenK.has(k), `${a.id}: key ${k} twice`); seenK.add(k); } }
  for (const k of keys) for (const key of k.keys) assert.ok(!seenK.has(key), `${k.id}'s ${key} clashes`), seenK.add(key);
  assert.ok(conflicts('speeder.boost', 2, 'Shift').length === 0);
  const lines = helpFor('speeder').join(' ');
  assert.match(lines, /BOOST/); assert.match(lines, /DRIFT/); assert.match(lines, /CAMERA/);
  // the rover's own binds are as they were
  assert.equal(A('rover.brake').def.b, 1);
});
