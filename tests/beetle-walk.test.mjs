// Walking in the Trailglass Beetle's cabin (src/flight/roverwalk.js): over the floor grid worked out of the model's inside, sliding along what is in the way, the side doors' ways out only
// when they are open, the seat taken near it; the suit craft carries your place in the rover's frame and saves with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCraft, flyStep, placeOnGround } from '../src/flight/craft.js';
import { systemScene, v3, solid, atLatLon } from '../src/flight/world3d.js';
import { data, fresh } from './helpers.mjs';
import { loadBeetle, BEETLE } from '../src/vehicles/trailglass.js';
import { newLock, lockRequest, lockStep } from '../src/flight/roverlock.js';
import { roverWalkStep, poseSuit, worldOf, localOf, SEAT, nearSeat, doorZone, CAB } from '../src/flight/roverwalk.js';
import { packCraft } from '../src/flight/savegame.js';

const world = () => { const s = fresh('beetle-walk'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0); return { sc, b: sc.bodies.find((x) => solid(x) && x.relief >= 0) }; };
function stage() {
  const { sc, b } = world(), r = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, r, b.id, atLatLon(b, 0.2, 1.0), [0, 0, 1]);
  r.lock = newLock();
  const e = makeCraft('suit', [0, 0, 0]);
  e.fr = r.fr; e.f = r.f.slice(); e.r = r.r.slice(); e.u = r.u.slice(); e.inRover = { x: 1.0, y: 0 };
  Object.defineProperty(e, 'roverRef', { value: r, enumerable: false, writable: true });
  poseSuit(e);
  return { sc, r, e };
}
const go = (sc, e, n, input) => { for (let i = 0; i < n; i++) flyStep(sc, e, { yaw: 0, fwd: 0, side: 0, run: false, jump: false, ...input }, 1 / 60); };
test.before(async () => { await loadBeetle(); });

test('you stand in the cabin at the hunched walk\'s eye height over the rover\'s floor', () => {
  const { r, e } = stage();
  const [x, y, z] = localOf(r, e.p);
  assert.ok(Math.abs(x - 1.0) < 1e-6 && Math.abs(y) < 1e-6);
  assert.ok(Math.abs(z + 1.7 - (BEETLE.floor + BEETLE.standEye) - 0.0) < 0.01 || Math.abs(z - CAB.feet) < 1e-6, `feet at ${z}`);
  assert.ok(v3.dot(e.u, r.u) > 0.999999);
});
test('forward is walked at 1.5 m/s along the way you face and stops at the fittings', () => {
  const { sc, r, e } = stage();
  go(sc, e, 30, { fwd: 1 }); // half a second ahead (fore)
  const [x] = localOf(r, e.p), W = e.inRover;
  assert.ok(Math.abs(x - 1.0 - 0.75) < 0.05, `${x}`);
  go(sc, e, 600, { fwd: 1 }); // ten seconds: against the dash
  assert.ok(W.x < 3.2 && W.x > 2.0, `stopped at ${W.x}`);
  assert.ok(Math.abs(W.y) < 0.3, 'in the aisle');
});
test('sliding along a wall: turned to the bench, walking into it, you keep the way along it', () => {
  const { sc, r, e } = stage();
  e.f = v3.mul(r.r, 1); e.r = r.f.map((v) => -v); // facing starboard
  e.inRover.x = 1.0; e.inRover.y = 0.1;
  go(sc, e, 120, { fwd: 1 });
  assert.ok(Math.abs(e.inRover.y) < 0.6, 'the bench stops you: not through the wall');
});
test('a closed door is a wall; open (the steps down), its way leads out onto the steps', () => {
  const { sc, r, e } = stage();
  e.inRover.x = 0.62; e.inRover.y = -0.3; e.f = v3.mul(r.r, -1); e.r = r.f.slice(); // facing port, at the door
  go(sc, e, 120, { fwd: 1 });
  assert.equal(e.stepOut, null, 'shut: no way out');
  assert.ok(e.inRover.y >= -1.3 && e.inRover.y <= -1.0, `at the sill ${e.inRover.y}`);
  assert.equal(doorZone(e.inRover.x, e.inRover.y), 'port');
  lockRequest(r.lock, 'port', 'open'); for (let i = 0; i < 700; i++) lockStep(r.lock, 0.05);
  go(sc, e, 30, { fwd: 1 });
  assert.equal(e.stepOut, 'port', 'open: you go out through it');
  const f = e.f.slice(); e.f = v3.mul(r.r, 1); e.r = r.f.map((v) => -v); e.inRover.y = -1.25;
  go(sc, e, 5, { fwd: 1 });
  assert.equal(e.stepOut, null, 'walking back in is not walking out');
});
test('the seat is near the aisle beside it, and not from the back of the cabin', () => {
  assert.ok(nearSeat(SEAT.stand[0], SEAT.stand[1]));
  assert.ok(!nearSeat(0.0, 0));
  assert.ok(!nearSeat(0.62, -1.0), 'the door is not the seat');
  assert.equal(doorZone(2.0, 0), null);
});
test('your place in the rover\'s frame is saved with the walker and the rover\'s lock, and the rover\'s reference is not (it is found again)', () => {
  const { r, e } = stage();
  r.lock.phase = 'open'; r.lock.side = 'port';
  const o = packCraft(e), pr = packCraft(r);
  assert.deepEqual(o.inRover, { x: 1.0, y: 0 });
  assert.equal(o.roverRef, undefined);
  assert.equal(JSON.parse(JSON.stringify(pr)).lock.phase, 'open');
  assert.doesNotThrow(() => JSON.stringify(o));
});
test('kneeling takes the floor down with the rover: your feet go down 0.25 m', () => {
  const { sc, r, e } = stage();
  const z0 = localOf(r, e.p)[2];
  r.lock.kneel = 1; go(sc, e, 2, {});
  assert.ok(Math.abs(z0 - localOf(r, e.p)[2] - 0.25) < 1e-6);
});
