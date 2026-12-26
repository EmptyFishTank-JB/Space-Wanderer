// The Beetle with no wheel on the ground (Elite's SRV, the owner's binds): the left stick pitches and rolls it, the
// triggers and the steering don't, the turn rate and the tilt are limited and eased, and driving is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, AIR_RATE, AIR_TILT } from '../src/flight/craft.js';
import { pad } from '../src/ui/gamepad.js';
import { controls, loadControls, axis, setAxis, keysOf } from '../src/ui/controls.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

const world = () => { const b = { id: 'w', kind: 'planet', type: 'rocky', c: [0, 0, 0], R: 1000, g: 1.6, relief: 0, seed: 1, b: {} }; return { byId: { w: b }, bodies: [b], t: 0 }; };
const rover = (hop = 400) => { const c = makeCraft('rover', [0, 0, 1000.0013], [1, 0, 0], [0, 0, 1], { kind: 'spin', id: 'w' }); c.hop = hop; c.vh = 0; c.jet = 1; return c; };
const IN = { pitch: 0, yaw: 0, roll: 0, brake: false, up: 0 };
const DT = 1 / 60, deg = (r) => r * 180 / Math.PI;
const up = (c) => v3.norm(c.p);
const tilt = (c) => deg(Math.acos(Math.min(1, v3.dot(c.u, up(c)))));
const fly = (sc, c, input, s) => { for (let i = 0; i < Math.round(s / DT); i++) flyStep(sc, c, input, DT); };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b))));

test('pitch + lifts the nose, - drops it; roll + drops the right side', () => {
  const sc = world();
  const a = rover(); fly(sc, a, { ...IN, pitch: 1 }, 0.3);
  assert.ok(v3.dot(a.f, up(a)) > 0.1, 'nose up');
  const b = rover(); fly(sc, b, { ...IN, pitch: -1 }, 0.3);
  assert.ok(v3.dot(b.f, up(b)) < -0.1, 'nose down');
  const c = rover(); fly(sc, c, { ...IN, roll: 1 }, 0.3);
  assert.ok(v3.dot(c.r, up(c)) < -0.1, 'right side down');
  assert.ok(Math.abs(v3.dot(c.f, up(c))) < 1e-6, 'a roll alone does not pitch');
});

test('the throttle (the triggers) and the steering do not turn it in the air', () => {
  const sc = world(), a = rover();
  a.throttle = 1; fly(sc, a, { ...IN, yaw: 1 }, 0.5);
  assert.ok(tilt(a) < 0.01, `level: ${tilt(a)}`);
  a.throttle = -1; fly(sc, a, IN, 0.5);
  assert.ok(tilt(a) < 0.01);
});

test('the turn rate eases up to AIR_RATE, and back to nothing with the stick let go', () => {
  const sc = world(), a = rover();
  let was = a.u.slice(); const rates = [];
  for (let i = 0; i < 30; i++) { flyStep(sc, a, { ...IN, roll: 1 }, DT); rates.push(angle(was, a.u) / DT); was = a.u.slice(); }
  assert.ok(rates[0] < 0.3 * AIR_RATE, `eased in: ${rates[0]}`);
  assert.ok(Math.max(...rates) <= AIR_RATE + 1e-3, `never faster: ${Math.max(...rates)}`);
  assert.ok(Math.max(...rates) > 0.8 * AIR_RATE, `gets there: ${Math.max(...rates)}`);
  fly(sc, a, IN, 1);
  was = a.u.slice(); flyStep(sc, a, IN, DT);
  assert.ok(angle(was, a.u) / DT < 0.02, 'still again');
});

test('the tilt stops at AIR_TILT, eased, on either axis and both together', () => {
  const sc = world();
  for (const input of [{ pitch: 1 }, { pitch: -1 }, { roll: 1 }, { roll: -1 }, { pitch: 1, roll: 1 }]) {
    const a = rover(); let most = 0;
    for (let i = 0; i < 300; i++) { flyStep(sc, a, { ...IN, ...input }, DT); most = Math.max(most, tilt(a)); }
    assert.ok(most <= AIR_TILT + 0.05, `${JSON.stringify(input)}: ${most}`);
    assert.ok(tilt(a) > AIR_TILT - 1, `reaches it: ${tilt(a)}`);
    assert.ok(Math.abs(v3.len(a.u) - 1) < 1e-9);
  }
});

test('thrown over further than AIR_TILT, it can be brought back but not tipped further', () => {
  const sc = world(), a = rover();
  // (rolled 70 degrees right, as off a cliff)
  const t = 70 * Math.PI / 180, u0 = a.u.slice(), r0 = a.r.slice();
  a.u = v3.add(v3.mul(u0, Math.cos(t)), v3.mul(r0, Math.sin(t))); a.r = v3.sub(v3.mul(r0, Math.cos(t)), v3.mul(u0, Math.sin(t)));
  const before = tilt(a);
  fly(sc, a, { ...IN, roll: 1 }, 0.5);
  assert.ok(tilt(a) <= before + 0.05, `no further: ${before} to ${tilt(a)}`);
  fly(sc, a, { ...IN, roll: -1 }, 0.5);
  assert.ok(tilt(a) < before - 15, `brought back: ${tilt(a)}`);
});

test('on the ground the pitch and roll inputs change nothing', () => {
  const run = (extra) => {
    const sc = world(), a = rover(0); a.throttle = 1;
    fly(sc, a, { ...IN, yaw: 0.5, ...extra }, 2);
    return [a.p, a.f, a.r, a.u, a.speedRover, a.yawRate];
  };
  assert.deepEqual(run({ pitch: 1, roll: -1 }), run({}));
});

test('the bindings: the left stick pitches (not inverted: back lifts the nose) and rolls, the arrows pitch', () => {
  loadControls(new MemoryStorage());
  assert.equal(controls.axes['rover.pitch'], 'LY');
  assert.equal(controls.axes['rover.roll'], 'LX');
  assert.equal(controls.axes['rover.steer'], 'LX');
  assert.deepEqual(keysOf('rover.kPitchUp').filter(Boolean), ['ArrowUp']);
  assert.deepEqual(keysOf('rover.kPitchDown').filter(Boolean), ['ArrowDown']);
  const saved = { connected: pad.connected, lx: pad.lx, ly: pad.ly, lt: pad.lt, rt: pad.rt };
  try {
    Object.assign(pad, { connected: true, lx: 0, ly: 1, lt: 1, rt: 1 });
    assert.equal(axis('rover.pitch'), 1, 'stick back (+y) is nose up, as the ship\'s');
    assert.equal(axis('rover.roll'), 0);
    Object.assign(pad, { lx: 1, ly: 0 });
    assert.equal(axis('rover.roll'), 1);
    assert.equal(axis('rover.pitch'), 0, 'the triggers are no part of it');
  } finally { Object.assign(pad, saved); }
  // setting an air axis to the steering's stick leaves the steering where it is
  setAxis('rover.roll', 'RX'); setAxis('rover.roll', 'LX');
  assert.equal(controls.axes['rover.steer'], 'LX');
  loadControls(new MemoryStorage());
});
