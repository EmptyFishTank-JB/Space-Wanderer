// The Trailglass Beetle's airlock (src/flight/roverlock.js) and the state its model is drawn from (src/flight/roverbody.js): kneel, pump down (red lamps), open, steps; shut, fill (green), rise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newLock, lockRequest, lockStep, busy, doorOpen, lockLamps, lockPose, LOCK } from '../src/flight/roverlock.js';
import { btOf, STATION_OF } from '../src/flight/roverbody.js';
import { loadBeetle } from '../src/vehicles/trailglass.js';
import { SWITCHES } from '../src/vehicles/beetle-switches.js';

const run = (L, secs, dt = 0.05) => { const ended = []; for (let t = 0; t < secs; t += dt) { const e = lockStep(L, dt); if (e) ended.push(e); } return ended; };

test('out: it kneels, pumps down, opens the door and folds the steps down, in that order', () => {
  const L = newLock();
  assert.equal(L.phase, 'idle'); assert.equal(L.pressure, 1);
  assert.equal(lockRequest(L, 'port', 'open'), true);
  assert.equal(lockRequest(L, 'stbd', 'open'), false, 'one door at a time');
  const ended = run(L, 30);
  assert.deepEqual(ended, ['kneeling', 'pumping', 'opening', 'stepping']);
  assert.equal(L.phase, 'open');
  assert.equal(L.kneel, 1); assert.equal(L.pressure, 0); assert.equal(L.door.port, 1); assert.equal(L.steps.port, 1); assert.equal(L.door.stbd, 0);
  assert.equal(doorOpen(L, 'port'), true); assert.equal(doorOpen(L, 'stbd'), false);
  assert.ok(Math.abs(lockPose(L).drop - 0.25) < 1e-9, 'the body sits 0.25 m lower');
});
test('the cabin lamps: green when full of air, red while it is pumped down or open to the outside', () => {
  const L = newLock();
  assert.deepEqual(lockLamps(L), { cabin_green: true, cabin_red: false });
  lockRequest(L, 'stbd', 'open'); run(L, LOCK.kneel + 1);
  assert.equal(lockLamps(L).cabin_red, true, 'pumping');
  run(L, 30);
  assert.deepEqual(lockLamps(L), { cabin_green: false, cabin_red: true });
});
test('in (or shut from inside): the steps stow, the door shuts, it fills and rises; nothing before it is settled', () => {
  const L = newLock();
  lockRequest(L, 'port', 'open'); run(L, 2);
  assert.equal(lockRequest(L, 'port', 'close'), false, 'not while it is opening');
  run(L, 30);
  assert.equal(lockRequest(L, 'stbd', 'close'), false, 'not the other side\'s');
  assert.equal(lockRequest(L, 'port', 'close'), true);
  assert.equal(busy(L), true);
  const ended = run(L, 30);
  assert.deepEqual(ended, ['stowing', 'closing', 'filling', 'rising']);
  assert.equal(L.phase, 'idle'); assert.equal(L.door.port, 0); assert.equal(L.steps.port, 0); assert.equal(L.pressure, 1); assert.equal(L.kneel, 0);
  assert.equal(lockLamps(L).cabin_green, true);
});
test('the model\'s state follows the lock, the steering and the wheels\' travel; its lamps follow the controls', async () => {
  await loadBeetle();
  const c = { wheelSteer: 0.3, wheelTravel: [0.1, 0, 0, 0, -0.05, 0], speedRover: 0, lights: true, lock: newLock() };
  lockRequest(c.lock, 'port', 'open'); run(c.lock, 30);
  const a = btOf(c, 0, { eye: 'cab' });
  assert.equal(a.st.door_port, 1); assert.equal(a.st.steps_port, 1); assert.ok(Math.abs(a.drop - 0.25) < 1e-9); assert.equal(a.eye, 'cab');
  assert.equal(a.st.steer, 0.3);
  assert.equal(a.st.travel[STATION_OF[0]], 0.1, 'game wheel 0 (rear port) is station 4');
  assert.equal(STATION_OF[0], 4); assert.equal(STATION_OF[4], 0);
  const bit = (name) => (a.mask >> SWITCHES.indexOf(name)) & 1;
  assert.equal(bit('headlights'), 1); assert.equal(bit('cabin_red'), 1); assert.equal(bit('cabin_green'), 0); assert.equal(bit('cabin_lights'), 1);
  const stamp = a.stamp, b = btOf(c, 0.1, {});
  assert.equal(b.stamp, stamp, 'the rig is not rebuilt for a state that has not moved');
  c.wheelSteer = -0.5; c.speedRover = 0.01;
  const d = btOf(c, 0.05, {});
  assert.ok(d.stamp > stamp);
  assert.equal((d.mask >> SWITCHES.indexOf('turn_port')) & 1, 1, 'steering to port at speed: the port signal (blinking)');
  c.speedRover = -0.01; assert.equal((btOf(c, 0, {}).mask >> SWITCHES.indexOf('reverse_lights')) & 1, 1);
});
