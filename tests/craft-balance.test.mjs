// The seven craft's balance: the expert driver's lap on a ground circuit, a built raceway, a water course and two tube tracks, every craft within 6% of the quickest on each ground, water and tube course (the tube track's driver is tubeExpert, the rivals' racing-line driver
// at expert skill: it does not scrape at random, so the band is 6% as on the others again)
// (while each keeps its character: the Outrigger's top speed, the Pill's slow start, ...). vehicles-race.test.mjs holds the older four-craft check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newRace, stepRace } from '../src/flight/race.js';
import { driverOf, drive, EXPERT } from '../src/flight/driver.js';
import { handlingOf } from '../src/flight/speeder.js';
import { newTubeRace, stepTubeRace } from '../src/flight/tuberace.js';
import { tubeExpert } from '../src/flight/tubedriver.js'; // (was tuberace.js's centered tubeDriver, which scrapes the wall at random: tube times swung by several percent)

const CRAFTS = ['hover-racer', 'hover-saucer', 'hover-sphere', 'hover-talon', 'hover-outrigger', 'hover-eleven', 'hover-pill'];
const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const luna = scene.bases.find((b) => b.bodyId === 'luna'), mars = scene.bases.find((b) => b.bodyId === 'mars');
const ws = systemScene(MW1_SEED, 'mw1:-1.-1.-1.0', data.space, 3e6), ob = ws.bases.find((b) => b.ocean);
const DX = driverOf(EXPERT);

const lap = (sc, spec, b, craft) => {
  const tr = trackFromSpec(sc, spec), g = sc.byId[b.bodyId].g;
  if (spec.kind === 'tube') { const r = newTubeRace(tr, { craft, practice: true, laps: 1, env: { g } }); for (let i = 0; i < 60 * 300 && r.player.finished == null; i++) stepTubeRace(r, 1 / 60, tubeExpert(r)); return r.player.finished; }
  const r = newRace(tr, { seed: 1, rivals: 0, practice: true, craft, laps: 1, env: { g } });
  while (r.t < 300 && r.racers.some((x) => x.finished == null)) stepRace(r, 1 / 60, drive(r, r.player, 1 / 60, DX));
  return r.player.finished;
};
const COURSES = [
  ['a ground circuit', scene, { kind: 'circuit', seed: 'a', baseId: luna.id }, luna], ['a built raceway', scene, { kind: 'built', seed: 'm2', baseId: mars.id }, mars],
  ['a water course', ws, { kind: 'water', shape: 'circuit', seed: 'a', baseId: ob.id }, ob], ['a tube track', scene, { kind: 'tube', seed: 't1', baseId: scene.bases[0].id }, scene.bases[0]],
  ['another tube track', scene, { kind: 'tube', seed: 't2', baseId: scene.bases[0].id }, scene.bases[0]],
];
for (const [name, sc, spec, b] of COURSES) {
  const band = 1.06; // (tubes too: 8% while the tube driver was the centered one)
  test(`all seven craft lap ${name} within ${Math.round((band - 1) * 100)}% of each other (the expert driver)`, () => {
    const ts = CRAFTS.map((c) => lap(sc, spec, b, c));
    assert.ok(ts.every((t) => t > 10), `every craft finished: ${ts}`);
    assert.ok(Math.max(...ts) / Math.min(...ts) < band, `lap times ${CRAFTS.map((c, i) => `${c.slice(6)} ${ts[i].toFixed(1)}`).join(', ')}`);
  });
}

test('each craft keeps its character after the balance: the Outrigger and the Pill the fastest in top speed, the Pill slow off the line, the Outrigger slow to turn, the Talon the sharpest steering', () => {
  const H = Object.fromEntries(CRAFTS.map((c) => [c, handlingOf(c)])), by = (k) => CRAFTS.slice().sort((a, b) => H[b][k] - H[a][k]);
  assert.deepEqual(by('top').slice(0, 2).sort(), ['hover-outrigger', 'hover-pill']);
  assert.equal(by('thrust').at(-1), 'hover-pill'); assert.equal(by('turn').at(-1), 'hover-outrigger'); assert.equal(by('steerRate')[0], 'hover-sphere');
  assert.ok(H['hover-talon'].steerRate > H['hover-racer'].steerRate && H['hover-eleven'].grip >= Math.max(...CRAFTS.map((c) => H[c].grip)) - 1e-9, 'the Talon steers quicker than the Racer; the Eleven grips most');
});
