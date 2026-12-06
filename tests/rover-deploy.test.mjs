// The Beetle goes out only with the ship down on dry ground: not docked at a station in space, not from an aerostat's
// pad in a giant's air (nor anywhere on a giant), not over water; on a world's own dry ground, or a port standing on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, atLatLon } from '../src/flight/world3d.js';
import { roverBlockedAt } from '../src/flight/beetle.js';

const sol = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
const D = Math.PI / 180;
const downOn = (id, la, lo, extra = {}) => { const b = sc.byId[id], n = atLatLon(b, la * D, lo * D); return { mode: 'landed', fr: { kind: 'spin', id }, p: n.map((x) => x * (b.R + 0.01)), ...extra }; };

test('on dry ground the rover goes out: the Moon, the Sahara, a settlement on Mars', () => {
  assert.equal(roverBlockedAt(sc, downOn('luna', 0.67, 23.47)), null);
  assert.equal(roverBlockedAt(sc, downOn('earth', 23, 13)), null);
  assert.equal(roverBlockedAt(sc, downOn('mars', 18.38, 77.58, { atBase: 'base:real:sol:jezero' })), null);
});

test('not docked at a station in space, nor before landing', () => {
  assert.match(roverBlockedAt(sc, { mode: 'docked', fr: { kind: 'station' }, p: [0, 0, 0] }), /station in space/);
  assert.match(roverBlockedAt(sc, { mode: 'normal', fr: { kind: 'spin', id: 'earth' }, p: [0, 0, 7000] }), /Land on a world/);
});

test("not from an aerostat's pad in a giant's air, nor anywhere on a giant", () => {
  assert.match(roverBlockedAt(sc, downOn('jupiter', 10, 40, { atSpire: 1, spireId: 'sagan' })), /aerostat/);
  assert.match(roverBlockedAt(sc, downOn('saturn', 0, 0)), /aerostat|solid ground/);
});

test('not over water: a sea on Earth, a water world', () => {
  assert.match(roverBlockedAt(sc, downOn('earth', 0, 200)), /Water under the ship/);
  sc.byId.oceanus = { id: 'oceanus', kind: 'planet', type: 'water_world', R: 6000 };
  assert.match(roverBlockedAt(sc, { mode: 'landed', fr: { kind: 'spin', id: 'oceanus' }, p: [0, 0, 6000] }), /Water under the ship/);
  delete sc.byId.oceanus;
});
