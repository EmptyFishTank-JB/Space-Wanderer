// The speeder's look-around (src/flight/racelook.js, wired in racesession.js, speedfx.js and controls.js): a small dead zone, position-based
// angles with their limits, the spring back (the same at any frame rate), R3's look-behind, the inverts, the hood's smaller range, the speed
// effects easing when looking off the line, and the bindings (R3 is the speeder's own, nothing else moved).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { LOOK, stickLook, newLook, stepLook, lookTarget, offAxis } from '../src/flight/racelook.js';
import { newFx, stepFx } from '../src/flight/speedfx.js';
import { SPEEDER } from '../src/flight/speeder.js';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';
import { controls, loadControls, ACTIONS, AXES, bindLabel, invertFor } from '../src/ui/controls.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

const D = 180 / Math.PI, deg = (r) => r * D;
const run = (look, secs, fps, st, behind = false, view = 'chase') => { for (let i = 0; i < Math.round(secs * fps); i++) stepLook(look, 1 / fps, st, behind, view); return look; };

test('a small dead zone: a resting stick does nothing, a push just past it starts from zero, full is full', () => {
  assert.deepEqual(stickLook(0.05, -0.06), { x: 0, y: 0 });
  assert.deepEqual(stickLook(0, 0), { x: 0, y: 0 });
  const a = stickLook(LOOK.dead + 0.01, 0);
  assert.ok(a.x > 0 && a.x < 0.03, `${a.x}`);
  assert.ok(Math.abs(stickLook(1, 0).x - 1) < 1e-9);
  const d = stickLook(0.7, 0.7); assert.ok(Math.hypot(d.x, d.y) <= 1 + 1e-9, 'never beyond full on a diagonal');
  const look = run(newLook(), 1, 60, stickLook(0.07, 0.07));
  assert.equal(look.yaw, 0); assert.equal(look.pitch, 0);
});

test('position-based and clamped: the stick deflection is the angle, up to 150 degrees of yaw and -15 to +35 of camera height', () => {
  const t = (x, y) => { const r = lookTarget('chase', { x, y }); return [deg(r.yaw), deg(r.pitch)]; };
  assert.ok(Math.abs(t(1, 0)[0] - 150) < 1e-9 && Math.abs(t(-1, 0)[0] + 150) < 1e-9);
  assert.ok(Math.abs(t(0.5, 0)[0] - 75) < 1e-9, 'half the stick, half the angle');
  assert.ok(Math.abs(t(0, 1)[1] - 35) < 1e-9, 'pushed down: the camera up 35');
  assert.ok(Math.abs(t(0, -1)[1] + 15) < 1e-9, 'pushed up: the camera 15 under the usual');
  assert.deepEqual(t(9, 9).map(Math.round), [150, 35], 'more than full is full');
  assert.deepEqual(t(-9, -9).map(Math.round), [-150, -15]);
  const look = run(newLook(), 2, 60, { x: 1, y: 1 });
  assert.ok(Math.abs(deg(look.yaw) - 150) < 0.5 && Math.abs(deg(look.pitch) - 35) < 0.5, `${deg(look.yaw)} ${deg(look.pitch)}`);
  assert.ok(Math.abs(deg(look.yaw)) <= 150 + 1e-9 && deg(look.pitch) <= 35 + 1e-9, 'never past the limits, even while easing');
  // eased: not there in one frame
  const one = stepLook(newLook(), 1 / 60, { x: 1, y: 0 }); assert.ok(deg(one.yaw) > 5 && deg(one.yaw) < 60, `${deg(one.yaw)}`);
});

test('springs back to behind in about a third of a second once let go, the same at 30, 60 and 144 frames a second', () => {
  const home = (fps, secs) => { const l = run(newLook(), 1, fps, { x: 1, y: 0.6 }); const y0 = l.yaw; run(l, secs, fps, { x: 0, y: 0 }); return [y0, l.yaw, l.pitch]; };
  for (const fps of [30, 60, 144]) {
    const [y0, y, p] = home(fps, 0.4);
    assert.ok(Math.abs(y) < 0.06 * y0, `${fps} fps: ${deg(y)} of ${deg(y0)} after 0.4 s`);
    assert.ok(Math.abs(y) > 0.001, 'smoothed, not a snap');
  }
  const a = home(30, 0.2)[1], b = home(60, 0.2)[1], c = home(120, 0.2)[1]; // (whole frames in 0.2 s)
  assert.ok(Math.abs(a - b) < 0.01 * Math.abs(b) + 1e-4 && Math.abs(b - c) < 0.01 * Math.abs(b) + 1e-4, `${a} ${b} ${c}`);
  const l = run(newLook(), 1, 60, { x: 1, y: 1 }); run(l, 2, 60, { x: 0, y: 0 });
  assert.equal(l.yaw, 0); assert.equal(l.pitch, 0);
  // the same going out
  const g = (fps) => run(newLook(), 0.2, fps, { x: 1, y: 0 }).yaw;
  assert.ok(Math.abs(g(30) - g(120)) < 0.01 * g(120), 'eased out at the same rate');
});

test('R3 held: an instant look-behind, straight back, the way round the side you were on; let go and it comes home', () => {
  const l = run(newLook(), 0.6, 60, { x: 0, y: 0 }, true);
  assert.ok(Math.abs(deg(Math.abs(l.yaw)) - 180) < 1, `${deg(l.yaw)}`);
  const early = run(newLook(), 0.1, 60, { x: 0, y: 0 }, true);
  assert.ok(Math.abs(early.yaw) > 1.2, `quick: ${deg(early.yaw)} after 0.1 s`);
  const left = run(newLook(), 0.5, 60, { x: -0.8, y: 0 }); run(left, 0.5, 60, { x: -0.8, y: 0 }, true);
  assert.ok(left.yaw < -3.0, 'on the left side, it goes round the left');
  run(l, 0.5, 60, { x: 0, y: 0 }, false);
  assert.ok(Math.abs(l.yaw) < 0.05, `${l.yaw}`);
  assert.ok(offAxis(newLook()) === 0 && offAxis({ yaw: Math.PI }) === 1);
});

test('inverts: X and Y each flip the stick, and the speeder takes the chase camera\'s invert', () => {
  const n = stickLook(0.8, 0.8), i = stickLook(0.8, 0.8, { invertX: true, invertY: true });
  assert.ok(Math.abs(n.x + i.x) < 1e-12 && Math.abs(n.y + i.y) < 1e-12 && n.x > 0 && n.y > 0);
  const x = stickLook(0.8, 0.8, { invertX: true }); assert.ok(x.x < 0 && x.y > 0);
  loadControls(new MemoryStorage());
  controls.invertChaseY = false; assert.equal(invertFor('speeder'), false);
  controls.invertChaseY = true; assert.equal(invertFor('speeder'), true);
  assert.equal(invertFor('ship'), controls.invertFly, 'the ship keeps its own');
  controls.invertChaseY = false;
  const st = new MemoryStorage(); loadControls(st); controls.invertChaseX = true; controls.invertChaseY = true;
  // (kept between visits)
  const o = JSON.parse(JSON.stringify({ x: controls.invertChaseX, y: controls.invertChaseY })); assert.deepEqual(o, { x: true, y: true });
  loadControls(new MemoryStorage()); assert.equal(controls.invertChaseX, false);
});

test('the hood turns the head within a smaller range: 100 degrees either way, 25 up and 20 down', () => {
  const t = (x, y, b = false) => { const r = lookTarget('hood', { x, y }, b); return [Math.round(deg(r.yaw)), Math.round(deg(r.pitch))]; };
  assert.deepEqual(t(1, -1), [100, 25]); assert.deepEqual(t(-1, 1), [-100, -20]); assert.deepEqual(t(5, -5), [100, 25]);
  assert.equal(t(0, 0, true)[0], 100, 'R3: the head as far round as it goes');
  const l = run(newLook(), 1, 60, { x: 1, y: 0 }, false, 'hood'); assert.ok(deg(l.yaw) <= 100.0001);
});

test('speed effects when looking off the line: the radial blur and fringes ease, the roll turns with the view, nothing else breaks', () => {
  const s = { speed: SPEEDER.top, accel: 30, bank: 0.4, slip: 0, rough: 0, alt: 1.6, boosting: false, drifting: false };
  const at = (o) => { const fx = newFx(); let out; for (let i = 0; i < 180; i++) out = stepFx(fx, s, 1 / 60, { level: 1, ...o }); return out; };
  const fwd = at({}), side = at({ lookYaw: Math.PI / 2, lookOff: 1 }), back = at({ lookYaw: Math.PI, lookOff: 1 });
  assert.ok(fwd.blur > 0.5, `${fwd.blur}`); assert.ok(back.blur < fwd.blur * 0.2, `${back.blur}`);
  assert.ok(back.caK < fwd.caK && back.caK > 1);
  assert.ok(back.back < fwd.back && back.back > fwd.back - 3, 'the pull-back eased a little, not flipped');
  assert.ok(fwd.roll > 0.05 && back.roll < -0.05 && Math.abs(side.roll) < 0.01, `${fwd.roll} ${side.roll} ${back.roll}`);
  assert.ok(Math.abs(back.fov - fwd.fov) < 1e-9, 'the field of view is the speed\'s');
  const calm = at({ lookOff: 0 }); assert.equal(calm.blur, fwd.blur, 'on the line: as before');
  assert.ok(Math.abs(offAxis({ yaw: 10 / D })) === 0 && offAxis({ yaw: 50 / D }) > 0.2 && offAxis({ yaw: 50 / D }) < 0.8);
});

test('the camera, on a real track: it orbits the speeder by the yaw, looks back from in front, and is where it was with nothing pushed', () => {
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
  const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
  const m = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
  const rs = new RaceSession({ scene, body, track: trackFromSpec(scene, m.track), name: 'You', rivals: 1, seed: 'look', level: 1, camLag: 0 });
  const idle = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
  for (let i = 0; i < 30; i++) rs.step(1 / 60, idle, { x: 0, y: 0, behind: false });
  const v0 = rs.view(), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let i = 0; i < 60; i++) rs.step(1 / 60, idle, { x: 0, y: 0, behind: true });
  const v1 = rs.view();
  assert.ok(dot(v0.cam.f, v1.cam.f) < -0.9, `looking back: ${dot(v0.cam.f, v1.cam.f)}`);
  for (const x of [...v1.cam.p, ...v1.cam.f, ...v1.cam.r, ...v1.cam.u]) assert.ok(Number.isFinite(x));
  assert.ok(Math.abs(dot(v1.cam.f, v1.cam.r)) < 1e-6, 'orthonormal');
  // (the eye moved round: from the speeder's back to its front, so what it looks at is behind)
  assert.ok(dot(v0.cam.r, v1.cam.r) < -0.9, 'its right is the speeder\'s left');
  for (let i = 0; i < 90; i++) rs.step(1 / 60, idle, { x: 0, y: 0, behind: false });
  const v2 = rs.view();
  assert.ok(dot(v0.cam.f, v2.cam.f) > 0.999, 'back behind it once let go');
  // the hood: the head turns
  rs.viewName = 'hood'; for (let i = 0; i < 90; i++) rs.step(1 / 60, idle, { x: 1, y: 0, behind: false });
  const h = rs.view(); assert.ok(dot(v0.cam.f, h.cam.f) < Math.cos(80 / D) && dot(v0.cam.f, h.cam.f) > Math.cos(110 / D), `${dot(v0.cam.f, h.cam.f)}`);
});

test('the bindings: R3 is the speeder\'s look-behind (hold), the right stick its look-around, no clash in its place, the ship\'s untouched', () => {
  loadControls(new MemoryStorage());
  const lb = ACTIONS.find((a) => a.id === 'speeder.lookBack');
  assert.ok(lb && lb.hold && bindLabel(controls.bind['speeder.lookBack']) === 'RS');
  assert.equal(controls.axes['speeder.lookX'], 'RX'); assert.equal(controls.axes['speeder.lookY'], 'RY');
  assert.ok(AXES.find((a) => a.id === 'speeder.lookY').y, 'invert Y applies');
  const same = ACTIONS.filter((a) => a.place === 'speeder' && controls.bind[a.id] && bindLabel(controls.bind[a.id]) === 'RS');
  assert.equal(same.length, 1, 'nothing else in the speeder place is on RS');
  assert.equal(bindLabel(controls.bind['ship.look']), 'RS', 'the ship\'s free look stays on RS');
  assert.equal(controls.axes['ship.yaw'], 'RX'); assert.equal(controls.axes['ship.pitch'], 'RY');
  assert.deepEqual(controls.keys['speeder.lookBack'], ['b', null]);
  const keys = Object.entries(controls.keys).filter(([id]) => id.startsWith('speeder.')).flatMap(([, v]) => v).filter(Boolean);
  assert.equal(keys.filter((k) => k === 'b').length, 1, 'B is only the look-behind among the speeder\'s keys');
});
