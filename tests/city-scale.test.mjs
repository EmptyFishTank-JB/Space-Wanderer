// City scale: the rover set in the city's meters. The city is built at real sizes (a car 4.4 m, a bus 11 x 3.0 m, a storey 3.4 m, a person 1.75 m); the Trailglass Beetle was drawn 6.8 m long, 4.4 m tall with the
// driver's eye 3.9 m over the road, so from the cab the city looked like a model. beetle-scale.js sets it at BEETLE_SCALE of that: these keep its mesh, its box, its eye and its wheels agreeing with each other and with the streets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BEETLE_SCALE, CLASSIC_SCALE } from '../src/flight/beetle-scale.js'; // (CLASSIC_SCALE: the old hand-coded mesh's, drawn at the new rover's size; BEETLE_SCALE is 1 now)
import { beetleMesh } from '../src/flight/models.js';
import { beetleStance, beetleWheelRadius } from '../src/flight/beetle-classic.js'; // (the old hand-coded mesh's own stance: the new rover's is beetle-suspension.js's)
import { ROVER_EYE, ROVER_REAR_LENS } from '../src/flight/rover-cab.js';
import { SPEC } from '../src/flight/craft.js';
import { ST } from '../src/city/streets.js';
import { BLOCK, STREET } from '../src/city/gen.js';

const bounds = (mesh) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const f of mesh) for (const p of f.pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } return { lo, hi, size: hi.map((h, i) => h - lo[i]) }; };
const CAR = { len: 4.4, hgt: 1.45 }, BUS = { len: 11, wid: 2.55, hgt: 3.0 }, PERSON_EYE = 1.62, LANE = 3.5;

test('the city is at real sizes: streets, blocks, the carriageway and the sidewalk', () => {
  assert.equal(STREET, 18); assert.equal(BLOCK, 96);
  assert.ok(ST.ROAD * 2 >= 2 * LANE && ST.ROAD * 2 <= 14, `a carriageway of ${ST.ROAD * 2} m: two lanes' worth or a little over`);
  assert.ok(ST.EDGE - ST.WALK0 >= 2 && ST.EDGE - ST.WALK0 <= 4, 'a sidewalk of 2 to 4 m');
  assert.ok(ST.SIDEWALK_H > 0.1 && ST.SIDEWALK_H < 0.25, 'a curb of 10 to 25 cm');
});

test('the Beetle is set in the world at BEETLE_SCALE of its design, in the size of a van and under a bus', () => {
  assert.equal(BEETLE_SCALE, 1, 'the Trailglass Beetle model is at its own size now (8.31 m, wider than a lane: the handover says so)'); // (was: 0.5 < BEETLE_SCALE < 0.8, the old design set at the city's scale)
  const b = bounds(beetleMesh('survey', 'empty')), [L, W, H] = b.size;
  assert.ok(L > CAR.len * 0.9 && L < 9.5, `${L.toFixed(2)} m long: a truck's (the fallback mesh at the new rover's size)`); // (was: under 5.6 m)
  assert.ok(W < 5.0, `${W.toFixed(2)} m wide on its wheels (the real Beetle is 4.05 m: wider than a lane (${LANE} m); the old mesh set at its length is stubbier)`); // (was: narrower than a lane)
  assert.ok(H <= 5.6, `${H.toFixed(2)} m tall with its mast (the real Beetle is 3.62 m, taller than a bus (${BUS.hgt} m))`); // (was: no taller than a bus)
  assert.ok(Math.abs(b.lo[2]) < 0.05, 'its tires on the ground line, the craft\'s origin on the ground'); // (was: the origin riding 1.3 m x BEETLE_SCALE up)
  assert.ok(Math.abs(SPEC.rover.clear * 1000 + b.lo[2]) < 0.05, `the craft's clearance (${SPEC.rover.clear * 1000} m) is where the mesh's tires are`); // (a couple of centimeters now)
});

test('the driver\'s eye: a truck cab\'s height over the road, inside the cab, between a person\'s and a bus driver\'s', () => {
  const b = bounds(beetleMesh('survey', 'empty')), over = SPEC.rover.clear * 1000 + ROVER_EYE[2];
  assert.ok(over > 2.0 && over < 2.8, `the eye is ${over.toFixed(2)} m over the road`);
  assert.ok(over / PERSON_EYE < 1.7, 'not more than 1.7 times a standing person\'s eye');
  assert.ok(ROVER_EYE[2] < b.hi[2] && ROVER_EYE[2] > 0, 'under the roof');
  assert.ok(ROVER_EYE[0] > b.lo[0] && ROVER_EYE[0] < b.hi[0] && Math.abs(ROVER_EYE[1]) < b.size[1] / 2, 'inside its length and width');
  assert.ok(ROVER_REAR_LENS[0] > b.lo[0] - 0.4 && ROVER_REAR_LENS[0] < ROVER_EYE[0] && ROVER_REAR_LENS[2] > b.lo[2], 'the rear lens at the back, over the ground');
});

test('the box, the stance and the mesh agree: the wheels are where the mesh puts them, and the box holds the hull', () => {
  const m = beetleMesh('survey', 'empty'), b = bounds(m), wheels = m.filter((f) => f.wheel);
  assert.ok(wheels.length > 0);
  const xs = new Set(wheels.map((f) => f.wheel.center[0].toFixed(3)));
  assert.deepEqual([...xs].sort(), beetleStance.axles.map((x) => (x * CLASSIC_SCALE).toFixed(3)).sort(), 'the three axles, scaled'); // (the old mesh's, at CLASSIC_SCALE)
  assert.ok(Math.abs(wheels[0].wheel.halfTrack - beetleStance.halfTrack * CLASSIC_SCALE) < 1e-9);
  assert.ok(Math.abs(wheels[0].wheel.L - (beetleStance.axles[2] - beetleStance.axles[1]) * CLASSIC_SCALE) < 1e-9);
  // (a wheel: its tire's reach down from the axle is the scaled radius)
  const w0 = wheels.filter((f) => f.wheel.center[0] === wheels[0].wheel.center[0] && f.wheel.side === wheels[0].wheel.side), zlo = Math.min(...w0.flatMap((f) => f.pts.map((p) => p[2])));
  assert.ok(Math.abs(wheels[0].wheel.center[2] - zlo - beetleWheelRadius * CLASSIC_SCALE) < 0.03, 'its tire\'s radius, scaled');
  const [bl, bw, bh] = SPEC.rover.box;
  assert.ok(bl * 2 >= b.size[0] * 0.9 && bl * 2 <= b.size[0] * 1.3 && bw * 2 > b.size[1] * 0.6 && bh > b.size[2] * 0.3, 'the collision box is the hull\'s, not the design\'s'); // (was 0.4: the old mesh set at the new rover's length is taller than the real one, mast and all)
});
