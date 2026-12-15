// The free camera's zoom, rotation lock and attachment (src/flight/freecam.js), and their bindings: the lens narrows
// and widens within its limits, a locked camera travels without turning, a camera fixed to the ship is carried with
// her (and one fixed to the world stays), and each has a pad button and a key on the FREE CAMERA page without a clash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startCam, stepCam, zoomFov, fovOf, zoomOf, attach, attachedToShip, FOV_DEFAULT, FOV_MIN, FOV_MAX, START_SPEED } from '../src/flight/freecam.js';
import { FOV } from '../src/render/celestial.js';
import { ACTIONS, KEY_ACTIONS, controls, loadControls, keysOf, conflicts, helpFor, PLACES } from '../src/ui/controls.js';
import { pad } from '../src/ui/gamepad.js';
import { BTN } from '../src/ui/gamepad.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const cam0 = () => startCam({ p: [0, 0, 0], f: [0, 0, 1], u: [0, 1, 0] }, START_SPEED);
const run = (cam, inp, secs, opts = {}) => { for (let t = 0; t < secs * 60; t++) stepCam(cam, inp, 1 / 60, opts); return cam; };
const ship = (p, yaw = 0) => ({ p, f: [Math.sin(yaw), 0, Math.cos(yaw)], r: [-Math.cos(yaw), 0, Math.sin(yaw)], u: [0, 1, 0] });

test('the camera\'s lens starts as the game\'s and zooms in and out between its limits, evenly', () => {
  near(FOV_DEFAULT, FOV); // (the game's own lens)
  const c = cam0();
  assert.equal(fovOf(c), FOV_DEFAULT); near(zoomOf(c), 1);
  run(c, { zoom: 1 }, 0.5);
  assert.ok(c.fov < FOV_DEFAULT && zoomOf(c) > 2, `in: ${c.fov} (x${zoomOf(c).toFixed(2)})`);
  const mid = c.fov;
  run(c, { zoom: -1 }, 0.5);
  near(c.fov, FOV_DEFAULT, 1e-9); // (the same time in and out: back where it was)
  run(c, { zoom: 1 }, 30); near(c.fov, FOV_MIN, 1e-12); // the longest lens
  run(c, { zoom: -1 }, 60); near(c.fov, FOV_MAX, 1e-12); // the widest
  assert.ok(mid > FOV_MIN && mid < FOV_DEFAULT);
  // half a push is half the rate; none changes nothing; the lens stays what it was when only travelling
  const h = cam0(), f = cam0(); run(h, { zoom: 0.5 }, 1); run(f, { zoom: 1 }, 0.5);
  near(h.fov, f.fov, 1e-9);
  const n = cam0(); run(n, { fwd: 1 }, 1); assert.equal(n.fov, undefined);
  near(zoomFov(1.0, 5, 1), FOV_MIN, 1e-12); // (a push beyond 1 is no more than 1)
  assert.ok(zoomFov(1.0, 1, 0) === 1.0 && zoomFov(undefined, 0, 1) === FOV_DEFAULT);
});

test('zoomed in, the aim turns finer, as a long lens wants', () => {
  const wide = cam0(), tele = cam0(); tele.fov = 0.35;
  stepCam(wide, { dyaw: 0.1 }, 1 / 60); stepCam(tele, { dyaw: 0.1 }, 1 / 60);
  const turned = (c) => Math.acos(Math.max(-1, Math.min(1, c.f[2])));
  assert.ok(turned(tele) < turned(wide) * 0.4, `${turned(tele)} against ${turned(wide)}`);
});

test('the rotation lock: no turn from the stick, the keys, the mouse or the roll, while travel and zoom go on', () => {
  const c = cam0(); c.lock = true;
  const f = [...c.f], u = [...c.u];
  run(c, { yaw: 1, pitch: 1, roll: 1, fwd: 1, zoom: 1 }, 2);
  stepCam(c, { dyaw: 0.5, dpitch: 0.5 }, 1 / 60);
  assert.deepEqual(c.f.map((x) => +x.toFixed(12)), f.map((x) => +x.toFixed(12)));
  assert.deepEqual(c.u.map((x) => +x.toFixed(12)), u.map((x) => +x.toFixed(12)));
  assert.ok(c.p[2] > 0.005, 'it travelled'); assert.ok(c.fov < FOV_DEFAULT, 'and zoomed');
  // unlocked, the same push turns it
  c.lock = false; run(c, { yaw: 1 }, 1);
  assert.ok(Math.abs(c.f[0]) > 0.1, 'free again');
  // a lock on a camera that is moving sideways keeps the heading too
  const d = cam0(); d.lock = true; run(d, { side: 1, up: 1 }, 2);
  assert.deepEqual(d.f, [0, 0, 1]);
});

test('fixed to the world it stays put when the ship moves; fixed to the ship it is carried with her, turns and all', () => {
  const s0 = ship([10, 0, 0]);
  const w = cam0(); w.p = [10, 0, 0.002]; attach(w, 'world', s0);
  assert.equal(attachedToShip(w), false); assert.equal(w.rel, null);
  stepCam(w, {}, 1 / 60, { frame: ship([50, 3, 9], 1.2) });
  assert.deepEqual(w.p, [10, 0, 0.002], 'the world one stays where it is put');
  assert.deepEqual(w.f, [0, 0, 1]);

  // the same camera, fixed to the ship
  const c = cam0(); c.p = [10.003, 0.001, 0.002]; // (3 m abeam, 2 m ahead, 1 m up of the ship)
  attach(c, 'ship', s0);
  assert.ok(attachedToShip(c));
  const rel = c.rel.p;
  stepCam(c, {}, 1 / 60, { frame: s0 });
  near(c.p[0], 10.003, 1e-9); // (still ship: no move)
  // the ship goes 1 km on, yawed a quarter turn: the camera is where it was against her, and looks as it did against her
  const s1 = ship([10, 5, 1], Math.PI / 2);
  stepCam(c, {}, 1 / 60, { frame: s1 });
  const back = [0, 1, 2].map((i) => c.p[i] - s1.p[i]);
  const dotp = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  near(dotp(back, s1.f), rel[0], 1e-9); near(dotp(back, s1.r), rel[1], 1e-9); near(dotp(back, s1.u), rel[2], 1e-9);
  near(dotp(c.f, s1.f), 1, 1e-9); // (it looked along the ship's nose: it still does)
  near(Math.hypot(...c.f), 1, 1e-9); near(dotp(c.f, c.u), 0, 1e-9);
  // flown, it is flown in the ship's frame: it moves on from where the ship put it
  stepCam(c, { fwd: 1 }, 1, { frame: s1 });
  const rel2 = c.rel.p;
  c.v = [0, 0, 0]; // (still, so the step only carries it)
  stepCam(c, {}, 1 / 60, { frame: ship([100, 0, -4], 2.5) });
  const t = ship([100, 0, -4], 2.5), b2 = [0, 1, 2].map((i) => c.p[i] - t.p[i]);
  near(dotp(b2, t.f), rel2[0], 1e-9); near(dotp(b2, t.r), rel2[1], 1e-9); near(dotp(b2, t.u), rel2[2], 1e-9);
  // back to the world: it stays where it is, wherever the ship goes
  attach(c, 'world', t); const where = [...c.p];
  stepCam(c, {}, 1 / 60, { frame: ship([-30, 2, 2], 0.3) });
  assert.deepEqual(c.p, where);
});

test('attached to the ship, with the turning locked, it turns only as she does', () => {
  const s0 = ship([0, 0, 0]), c = cam0(); c.p = [0.001, 0, 0]; c.lock = true; attach(c, 'ship', s0);
  run(c, { yaw: 1, pitch: 1 }, 1, { frame: s0 });
  near(c.f[2], 1, 1e-12);
  const s1 = ship([0, 0, 0], Math.PI / 2);
  stepCam(c, { yaw: 1 }, 1 / 60, { frame: s1 });
  near(c.f[0], 1, 1e-9); // (looking along her nose, which is turned to +x)
});

// ───────── its bindings ─────────
const gp = { connected: true, id: 'test pad', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [gp] }, configurable: true });

test('zoom, the lock and the attachment each have a pad button and a key on the free camera\'s page, clashing with nothing', () => {
  loadControls(new MemoryStorage());
  const btn = (id) => ACTIONS.find((a) => a.id === id);
  assert.deepEqual(btn('cam.zoomIn').def, { mods: [], b: BTN.RIGHT }); assert.deepEqual(btn('cam.zoomOut').def, { mods: [], b: BTN.LEFT });
  assert.ok(btn('cam.zoomIn').hold && btn('cam.zoomOut').hold, 'held: the lens moves while it is');
  assert.deepEqual(btn('cam.lock').def, { mods: [], b: BTN.RS }); assert.deepEqual(btn('cam.attach').def, { mods: [], b: BTN.BACK });
  assert.ok(!btn('cam.lock').hold && !btn('cam.attach').hold, 'toggles');
  const ids = ['cam.zoomIn', 'cam.zoomOut', 'cam.lock', 'cam.attach'];
  // no two of the page's pad bindings the same, none of these in conflict, and a key for each, none shared on the page
  const pads = ACTIONS.filter((a) => a.place === 'cam' && a.def).map((a) => JSON.stringify(a.def));
  assert.equal(new Set(pads).size, pads.length, 'the page\'s buttons are all different');
  for (const id of ids) assert.deepEqual(conflicts(id, 0, controls.bind[id]), [], id);
  const seen = new Map();
  for (const a of [...ACTIONS, ...KEY_ACTIONS].filter((x) => x.place === 'cam')) for (const key of keysOf(a.id).filter(Boolean)) { assert.ok(!seen.has(key), `${a.id} and ${seen.get(key)} share ${key}`); seen.set(key, a.id); }
  for (const id of ids) assert.ok(keysOf(id)[0], `${id} has a key`);
  assert.deepEqual(ids.map((id) => keysOf(id)[0]), ['z', 'x', 'k', 'g']);
  // the way into the camera (B + D-pad right) and the ship's own power D-pad are not touched
  for (const place of ['ship', 'rover', 'suit']) assert.deepEqual(btn(`${place}.freecam`).def, { mods: [BTN.B], b: BTN.RIGHT });
});

test('the camera\'s help lists them (zoom, lock turning, fixed to ship or world)', () => {
  loadControls(new MemoryStorage()); pad.connected = true;
  const text = helpFor('cam').join('\n');
  for (const w of ['ZOOM', 'LOCK TURNING', 'FIXED TO SHIP, WORLD']) assert.ok(text.includes(w), w);
  pad.connected = false;
  assert.ok(PLACES.some(([id]) => id === 'cam'));
});
