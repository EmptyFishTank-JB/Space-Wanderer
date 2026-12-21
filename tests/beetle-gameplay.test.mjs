// The Trailglass Beetle's gameplay numbers (assets/vehicles/TRAILGLASS_BEETLE_HANDOVER.md "What the game's data must follow"): its size at 1:1, six wheels of 0.72 m on the model's axles
// and track, the new travel, kneeling and steering, the craft's box and clearance, and the wheels touching the ground over rocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { beetleStance, beetleWheels, beetleWheelRadius, beetleTravel, solveBeetleStance, beetleWheelCenter, wheelAngle, frontAngleFor, STEER_LOCK, STEER_RATIO } from '../src/flight/beetle-suspension.js';
import { BEETLE_SCALE, CLASSIC_SCALE } from '../src/flight/beetle-scale.js';
import { SPEC } from '../src/flight/craft.js';
import { ROVER_EYE, ROVER_REAR_LENS } from '../src/flight/rover-cab.js';
import { ROCK } from '../src/flight/rockdrive.js';
import { loadBeetle, BEETLE } from '../src/vehicles/trailglass.js';
import { beetleMesh } from '../src/flight/models.js';

test('the Beetle is at its own size: nothing is scaled any more', () => {
  assert.equal(BEETLE_SCALE, 1);
  assert.deepEqual(ROVER_EYE, [2.317, -0.472, 2.7], 'the driver\'s eye in the port seat, 2.7 m over the ground');
  assert.deepEqual(ROVER_REAR_LENS, [-4.494, 0, 1.778]);
  const [hl, hw, hh] = SPEC.rover.box, c = SPEC.rover.boxC;
  assert.ok(hl * 2 > 8.3 && hl * 2 < 8.7 && hw * 2 > 4.0 && hh * 2 > 3.6, 'its 8.31 x 4.05 x 3.62 m box');
  assert.ok(c[2] > 1.5 && c[2] < 2.1, 'its middle over the ground');
  assert.ok(SPEC.rover.clear < 0.0001, 'the craft\'s origin is where its tires meet the ground');
});
test('six wheels of 0.72 m on the model\'s axles and track, steered by the same six-wheel geometry', async () => {
  const m = await loadBeetle(), S = m.layout.suspension;
  assert.equal(beetleWheelRadius, 0.72); assert.equal(beetleWheelRadius, S.wheel_radius);
  assert.deepEqual([...beetleStance.axles].sort(), [...S.axles_x].sort());
  assert.equal(beetleStance.halfTrack, S.half_track);
  assert.equal(beetleWheels.length, 6);
  for (const w of beetleWheels) assert.ok(Math.abs(w.center[2] - beetleWheelRadius) < 1e-9, 'the axle one radius over the ground');
  assert.equal(beetleTravel.kneel, S.lowered_by); assert.equal(beetleTravel.droop, S.travel_down);
  assert.equal(beetleWheels.find((w) => w.axle === 2).bump, S.travel_up.front); assert.equal(beetleWheels.find((w) => w.axle === 0).bump, S.travel_up.rear);
  assert.ok(Math.abs(STEER_LOCK - S.steer_degrees * Math.PI / 180) < 1e-12); assert.equal(STEER_RATIO, 3.4);
  assert.equal(ROCK.wheel, 0.72);
  // the front and the rear steer opposite ways, the middle stays straight, the inside more
  const a = STEER_LOCK, L = beetleStance.axles[2] - beetleStance.axles[1];
  assert.ok(wheelAngle(a, L, 1) > 0 && wheelAngle(a, beetleStance.axles[0] - beetleStance.axles[1], 1) < 0);
  assert.equal(wheelAngle(a, 0, 1), 0);
  assert.ok(Math.abs(wheelAngle(a, L, -1)) !== Math.abs(wheelAngle(a, L, 1)));
  assert.equal(frontAngleFor(10, 1), STEER_LOCK, 'held at its lock');
});
test('level ground: the body at neutral, every wheel on it; a rock under one wheel lifts it, the body takes the mean', () => {
  const flat = solveBeetleStance([0, 0, 0, 0, 0, 0]);
  assert.ok(Math.abs(flat.body) < 1e-9); assert.ok(flat.wheels.every((w) => Math.abs(w.travel) < 1e-9 && w.contact));
  const bump = solveBeetleStance([0, 0, 0, 0, 0.3, 0]); // a rock under the front port wheel
  assert.ok(bump.wheels[4].travel > 0.15 && bump.wheels[4].travel <= 0.25 + 1e-9, `${bump.wheels[4].travel}: at most 0.25 m up in front`);
  assert.ok(bump.wheels.every((w) => w.travel >= -beetleTravel.droop - 1e-9));
  const rear = solveBeetleStance([0.5, 0, 0, 0, 0, 0]);
  assert.ok(rear.wheels[0].travel <= 0.36 + 1e-9 && rear.wheels[0].travel > 0.25, 'the rear rises more: 0.36 m');
  const knelt = solveBeetleStance([0, 0, 0, 0, 0, 0], 1);
  assert.ok(Math.abs(knelt.body + 0.25) < 1e-9, 'kneeling 0.25 m');
  const c = beetleWheelCenter(4, 0.2);
  assert.ok(Math.abs(c[2] - 0.92) < 1e-9 && Math.abs(Math.abs(c[1]) - beetleStance.halfTrack) < 0.1);
});
test('the old hand-coded Beetle is drawn at the new one\'s size for the processor and ?beetle=classic', () => {
  assert.ok(CLASSIC_SCALE > 1.1 && CLASSIC_SCALE < 1.4);
  const zs = beetleMesh('survey', 'empty').flatMap((f) => f.pts.map((p) => p[2])), xs = beetleMesh('survey', 'empty').flatMap((f) => f.pts.map((p) => p[0]));
  assert.ok(Math.abs(Math.min(...zs)) < 0.05, 'its tires on the ground line');
  assert.ok(Math.max(...xs) - Math.min(...xs) > 7.5 && Math.max(...xs) - Math.min(...xs) < 9.5, `${Math.max(...xs) - Math.min(...xs)} m long`);
});
