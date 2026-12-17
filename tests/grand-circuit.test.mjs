// The Grand Circuit tube track (assets/models/grand-circuit, a ride line from Blender like the Plunge's): it loads over a site at its 41.5 km, runs the length's
// default of two laps, and is offered as a race at Tranquility Base (and at some other venues by hash).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { registerTubeFile } from '../src/flight/tubetrack.js';
import { trackJsonOf } from '../src/tracks/model.js';
import { TRACK } from '../src/tracks/data/grand-circuit.js';
import { grandVenue, raceWork, ports, NOODLE_VENUE } from '../src/flight/missions.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
registerTubeFile('grand-circuit', trackJsonOf(TRACK)); // (as main.js does)

test('the Grand Circuit loads at its length and runs two laps', () => {
  const tr = trackFromSpec(scene, { kind: 'tube', seed: 'x:grand-circuit', baseId: scene.bases[0].id, file: 'grand-circuit' });
  assert.ok(tr, 'the track');
  assert.ok(Math.abs(tr.length - 41536) < 500, `length ${tr.length}`);
  assert.equal(tr.laps, 2);
});

test('it is offered at Tranquility Base and at some venues, not all', () => {
  const offered = scene.bases.filter((b) => grandVenue(b));
  assert.ok(offered.length > 0 && offered.length < scene.bases.length, `${offered.length} of ${scene.bases.length}`);
  const port = ports(scene).find((p) => p.id === NOODLE_VENUE);
  assert.ok(port, 'Tranquility Base');
  const work = raceWork(scene, port, sys.startMt, 0) || [];
  assert.ok(work.some((m) => m.track && m.track.file === 'grand-circuit' && /Grand Circuit/.test(m.title)), 'on its board');
});
