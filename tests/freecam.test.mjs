// The free camera's movement model (src/flight/freecam.js): travel and look in the camera's own frame, roll,
// the eased speed and its steps, the leash to the ship, the level, and its bindings on the Controls screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startCam, stepCam, level, square, stepSpeed, speedOf, SPEEDS, START_SPEED, FAST_K, REACH_KM, distance } from '../src/flight/freecam.js';
import { ACTIONS, AXES, KEY_ACTIONS, PLACES, controls, loadControls, keysOf, axis, conflicts } from '../src/ui/controls.js';
import { pad } from '../src/ui/gamepad.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(...a);
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const cam0 = (speed = START_SPEED) => startCam({ p: [0, 0, 0], f: [0, 0, 1], u: [0, 1, 0] }, speed);
const run = (cam, inp, secs, opts = {}) => { for (let t = 0; t < secs * 60; t++) stepCam(cam, inp, 1 / 60, opts); return cam; };
const square3 = (c) => { near(len(c.f), 1); near(len(c.u), 1); near(len(c.r), 1); near(dot(c.f, c.u), 0); near(dot(c.f, c.r), 0); near(dot(c.u, c.r), 0); };

test('a camera starts still, square, with the right to the right of forward', () => {
  const c = cam0();
  assert.deepEqual(c.v, [0, 0, 0]);
  square3(c);
  // (the game's frame: r = f × u)
  assert.deepEqual(c.r.map((x) => Math.round(x)), [-1, 0, 0]);
  // a slanted up is squared to forward
  const d = startCam({ p: [1, 2, 3], f: [0, 0, 1], u: [0, 1, 1] });
  square3(d); near(d.u[2], 0);
});

test('travel is in the camera\'s own frame: forward, side and up follow where it looks', () => {
  const c = cam0(); // looks along +z, up +y, right -x
  run(c, { fwd: 1 }, 3);
  assert.ok(c.p[2] > 0.01 && Math.abs(c.p[0]) < 1e-9 && Math.abs(c.p[1]) < 1e-9, 'forward went along where it looks');
  const d = cam0(); run(d, { side: 1 }, 3);
  assert.ok(d.p[0] < -0.01, 'right is the camera\'s right');
  const e = cam0(); run(e, { up: 1 }, 3);
  assert.ok(e.p[1] > 0.01, 'up is the camera\'s up');
  const g = cam0(); run(g, { fwd: -1 }, 3);
  assert.ok(g.p[2] < -0.01, 'back');
  // turned to the right a quarter turn, forward goes along the old right
  const h = cam0(); stepCam(h, { dyaw: Math.PI / 2 }, 0);
  run(h, { fwd: 1 }, 3);
  assert.ok(h.p[0] < -0.01 && Math.abs(h.p[2]) < 1e-3, `yawed right, then forward: ${h.p}`);
});

test('the speed is eased, settles at the cruising speed, and a diagonal is no faster', () => {
  const c = cam0(5); // 10 m/s
  stepCam(c, { fwd: 1 }, 1 / 60);
  assert.ok(len(c.v) * 1000 < 10 * 0.2, 'it does not jump to speed');
  run(c, { fwd: 1 }, 3);
  near(len(c.v) * 1000, speedOf(5), 0.05);
  const d = cam0(5); run(d, { fwd: 1, side: 1, up: 1 }, 3);
  near(len(d.v) * 1000, speedOf(5), 0.05);
  // a half push is half the speed; let go and it glides to rest
  const e = cam0(5); run(e, { fwd: 0.5 }, 3);
  near(len(e.v) * 1000, speedOf(5) / 2, 0.05);
  run(e, {}, 3);
  assert.ok(len(e.v) * 1000 < 0.05, 'at rest again');
});

test('speed steps stay in the list, and fast is four times', () => {
  assert.equal(stepSpeed(0, -1), 0);
  assert.equal(stepSpeed(SPEEDS.length - 1, 1), SPEEDS.length - 1);
  assert.equal(stepSpeed(3, 1), 4);
  assert.equal(stepSpeed(3, -1), 2);
  assert.ok(SPEEDS.every((v, i) => !i || v > SPEEDS[i - 1]), 'in order');
  assert.ok(SPEEDS[0] <= 0.5 && SPEEDS[SPEEDS.length - 1] >= 1000, 'a creep to frame with, a dash across a station');
  const a = cam0(4), b = cam0(4);
  run(a, { fwd: 1 }, 4); run(b, { fwd: 1, fast: true }, 4);
  near(len(b.v) / len(a.v), FAST_K, 0.01);
});

test('looking turns about the camera\'s own axes and keeps the frame square, turn after turn', () => {
  const c = cam0();
  run(c, { yaw: 1 }, 1);
  assert.ok(c.f[0] < -0.5, 'yaw right: forward swings to the right (−x)');
  square3(c);
  const d = cam0(); run(d, { pitch: 1 }, 0.5);
  assert.ok(d.f[1] > 0.3 && d.u[2] < 0, 'pitch up: forward rises, up tips back');
  // all the way over the top and round: no flip, no drift
  const e = cam0(11); run(e, { pitch: 1, yaw: 0.3 }, 20);
  square3(e);
  // the mouse turns by the angle it gives
  const f = cam0(); stepCam(f, { dyaw: 0.25 }, 0);
  near(dot(f.f, [0, 0, 1]), Math.cos(0.25), 1e-9);
  assert.ok(f.f[0] < 0, 'a positive dyaw is to the right');
  const g = cam0(); stepCam(g, { dpitch: 0.25 }, 0);
  assert.ok(g.f[1] > 0, 'a positive dpitch is up');
});

test('the finer speeds turn slower, to frame with', () => {
  const slow = cam0(0), quick = cam0(SPEEDS.length - 1);
  run(slow, { yaw: 1 }, 0.5); run(quick, { yaw: 1 }, 0.5);
  assert.ok(Math.acos(slow.f[2]) < Math.acos(quick.f[2]) * 0.7);
});

test('roll turns about the line of sight and leaves it where it is', () => {
  const c = cam0();
  run(c, { roll: 1 }, 0.5);
  near(c.f[0], 0); near(c.f[1], 0); near(c.f[2], 1);
  assert.ok(c.u[0] < -0.2 && c.u[1] < 1, 'rolled right: its up leans to its right (−x here)');
  square3(c);
  // a roll to the right then the left comes back
  run(c, { roll: -1 }, 0.5);
  near(c.u[1], 1, 1e-6);
  // travel up after a roll is along the camera's up, not the world's
  const d = cam0(); run(d, { roll: 1 }, 0.6); const up = [...d.u];
  d.p = [0, 0, 0]; d.v = [0, 0, 0];
  run(d, { up: 1 }, 2);
  assert.ok(dot(d.p, up) / len(d.p) > 0.999);
});

test('the camera keeps inside its reach of the ship, and slides along the edge', () => {
  const home = [10, 0, 0], c = startCam({ p: home, f: [0, 0, 1], u: [0, 1, 0] }, SPEEDS.length - 1);
  run(c, { fwd: 1, fast: true }, 30, { home });
  assert.ok(distance(c, home) <= REACH_KM + 1e-9, `kept in: ${distance(c, home)}`);
  assert.ok(distance(c, home) > REACH_KM - 1e-6, 'and it got there');
  // pushing on along the edge slides: sideways moves it round, still on the edge
  const at = [...c.p];
  run(c, { fwd: 1, side: 1, fast: true }, 2, { home });
  assert.ok(distance(c, home) <= REACH_KM + 1e-9);
  assert.ok(len([c.p[0] - at[0], c.p[1] - at[1], c.p[2] - at[2]]) > 0.1, 'slid along');
  // back in is free: coming home (a turn about, forward) works at once
  run(c, { yaw: 1 }, 3.2, { home });
  const d0 = distance(c, home); run(c, { fwd: 1 }, 2, { home });
  assert.ok(distance(c, home) < d0, 'back toward the ship');
  // a custom reach
  const e = cam0(SPEEDS.length - 1); run(e, { fwd: 1 }, 10, { home: [0, 0, 0], reach: 0.5 });
  assert.ok(distance(e, [0, 0, 0]) <= 0.5 + 1e-9);
});

test('level takes the roll out and keeps the line of sight', () => {
  const c = cam0(); run(c, { roll: 1, pitch: 0.4 }, 1);
  const f = [...c.f];
  level(c, [0, 1, 0]);
  square3(c);
  assert.deepEqual(c.f.map((x) => +x.toFixed(9)), f.map((x) => +x.toFixed(9)));
  near(dot(c.r, [0, 1, 0]), 0, 1e-9); // no lean: the right has no height
  assert.ok(c.u[1] > 0);
  // looking straight up: nothing to level against, left as it is
  const d = cam0(); stepCam(d, { dpitch: Math.PI / 2 }, 0);
  const u = [...d.u]; level(d, [0, 1, 0]);
  assert.deepEqual(d.u, u);
});

test('a zero or negative step changes nothing', () => {
  const c = cam0(); run(c, { fwd: 1 }, 1); const p = [...c.p];
  stepCam(c, { fwd: 1 }, 0); stepCam(c, { fwd: 1 }, -1);
  assert.deepEqual(c.p, p);
});

// ───────── its bindings ─────────
const gp = { connected: true, id: 'test pad', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [gp] }, configurable: true });

test('the free camera has its page, its pad scheme as the ship\'s with the gear down, and keys', () => {
  loadControls(new MemoryStorage());
  assert.ok(PLACES.some(([id]) => id === 'cam'));
  const ax = Object.fromEntries(AXES.filter((a) => a.place === 'cam').map((a) => [a.id, a.def]));
  assert.deepEqual(ax, { 'cam.moveX': 'LX', 'cam.moveY': 'LY', 'cam.lookX': 'RX', 'cam.lookY': 'RY', 'cam.up': 'RT', 'cam.down': 'LT' });
  const gear = Object.fromEntries(AXES.filter((a) => a.place === 'ship' && ['ship.pitch', 'ship.yaw'].includes(a.id)).map((a) => [a.id, a.def]));
  assert.equal(gear['ship.pitch'], ax['cam.lookY']); assert.equal(gear['ship.yaw'], ax['cam.lookX']);
  const btn = (id) => ACTIONS.find((a) => a.id === id);
  assert.deepEqual(btn('cam.rollL').def, { mods: [], b: 4 }); assert.deepEqual(btn('cam.rollR').def, { mods: [], b: 5 }); // the bumpers
  assert.ok(btn('cam.rollL').hold && btn('cam.rollR').hold);
  for (const place of ['ship', 'rover', 'suit']) assert.deepEqual(btn(`${place}.freecam`).def, { mods: [1], b: 15 }, `${place}: B+D-right is the way in`);
  // (the views' own combination went to it: unbound on the pad, no clash)
  assert.equal(btn('ship.view').def, null); assert.equal(btn('rover.view').def, null);
  loadControls(new MemoryStorage());
  for (const id of ['ship.freecam', 'rover.freecam']) assert.deepEqual(conflicts(id, 0, controls.bind[id]), [], id);
  // every one of its functions has a key, and no two in the page share one
  const seen = new Map();
  for (const a of [...ACTIONS, ...KEY_ACTIONS].filter((x) => x.place === 'cam')) for (const key of keysOf(a.id).filter(Boolean)) { assert.ok(!seen.has(key), `${a.id} and ${seen.get(key)} share ${key}`); seen.set(key, a.id); }
  for (const id of ['cam.kFwd', 'cam.kBack', 'cam.kLeft', 'cam.kRight', 'cam.kUp', 'cam.kDown', 'cam.rollL', 'cam.rollR', 'cam.exit', 'cam.faster', 'cam.slower', 'cam.hud', 'cam.level']) assert.ok(keysOf(id)[0], id);
});

test('the look stick follows free look\'s own invert Y, as the stick reads it', () => {
  loadControls(new MemoryStorage());
  pad.connected = true; gp.axes = [0, 0, 0, -1]; pad.poll(); // the right stick up
  const plain = axis('cam.lookY');
  controls.invertLookY = true;
  assert.equal(axis('cam.lookY'), -plain, 'flipped by the free look invert Y');
  controls.invertLookY = false; controls.invertFly = true;
  assert.equal(axis('cam.lookY'), plain, 'and not by the ship\'s');
  controls.invertFly = false; gp.axes = [0, 0, 0, 0]; pad.poll();
});
