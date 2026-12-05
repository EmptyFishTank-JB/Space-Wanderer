// What's under way when the flight's saved comes back with it: probes in flight, the mapping so far, the ship's recall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import { packSession, unpackSession } from '../src/flight/savegame.js';

test('probes in flight, the mapping runs, the recall and the rover from the helm are saved and come back', () => {
  const s0 = fresh('pending-save'), seed = s0.space.galaxySeed, sys = s0.space.systemId, sc = systemScene(seed, sys, data.space, 1e6);
  const s = { seed, systemId: sys, scene: sc, mt0: 1e6, t: 0, target: null, views: {}, comms: [], fighters: [], loot: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, route: null, ship: makeCraft('ship', [1e7, 0, 0]),
    probes: [{ fr: { kind: 'star' }, p: [1, 2, 3], v: [0, 1, 0], body: 'b1', left: 500 }], mapRuns: { b1: { fired: 3, impacts: [[1, 0, 0]], view: [0, 0, 1], face: 0.4 } }, recall: { t: 12 }, roverFromHelm: true };
  const back = unpackSession(JSON.parse(JSON.stringify(packSession(s, {}))), data.space);
  assert.deepEqual(back.probes, s.probes);
  assert.deepEqual(back.mapRuns, s.mapRuns);
  assert.deepEqual(back.recall, { t: 12 });
  assert.equal(back.roverFromHelm, true);
});
