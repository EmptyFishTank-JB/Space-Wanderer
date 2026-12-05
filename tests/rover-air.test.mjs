// The rover in the air on its thrusters: the drive pitches its nose, the steering rolls it; down crooked, a hard landing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';

const world = () => { const b = { id: 'w', kind: 'planet', type: 'rocky', c: [0, 0, 0], R: 1000, g: 1.6, relief: 0, seed: 1, b: {} }; return { byId: { w: b }, bodies: [b], t: 0 }; };
const rover = () => { const c = makeCraft('rover', [0, 0, 1000.0013], [1, 0, 0], [0, 0, 1], { kind: 'spin', id: 'w' }); c.hop = 40; c.vh = 0; c.jet = 1; return c; };
const IN = { yaw: 0, brake: false, up: 0 };

test('in the air the drive pitches the nose down and the steering rolls it right', () => {
  const sc = world();
  const a = rover(); a.throttle = 1;
  flyStep(sc, a, IN, 0.2);
  assert.ok(a.f[2] < -0.05, `nose down: ${a.f[2]}`);
  const b = rover(); b.throttle = 0;
  flyStep(sc, b, { ...IN, yaw: 1 }, 0.2);
  assert.ok(b.r[2] < -0.05, `right side down: ${b.r[2]}`);
  assert.ok(Math.abs(v3.len(b.u) - 1) < 1e-9);
});
