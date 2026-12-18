// A wall scrape in a tube costs speed (tubephys.js TUBEP.scrape.mu and .knock): friction by how hard the pads press into the wall, for as long as they are on it, and a share of the speed at each knock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { TUBEP } from '../src/flight/tubephys.js';
import { newTubeRace, stepTubeRace, tubeDriver } from '../src/flight/tuberace.js';
import { tubeExpert } from '../src/flight/tubedriver.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt), base = scene.bases[0];
const tr = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id });
const lap = (craft, driver) => {
  const r = newTubeRace(tr, { craft, practice: true, laps: 1, env: { g: scene.byId[base.bodyId].g } });
  for (let i = 0; i < 60 * 300 && r.player.finished == null; i++) stepTubeRace(r, 1 / 60, driver(r));
  return r.player.finished;
};

test('the scrape has a cost in named constants', () => {
  assert.ok(TUBEP.scrape.mu > 0 && TUBEP.scrape.knock > 0 && TUBEP.scrape.knock < 0.5);
});

test('scrapes cost the centered driver time: the lap with the friction off is quicker, and the expert (nearly clean) loses much less than the centered one', () => {
  const { mu, knock } = TUBEP.scrape, r = {};
  for (const [n, d] of [['c', tubeDriver], ['e', tubeExpert]]) {
    r[n] = lap('hover-racer', d);
    TUBEP.scrape.mu = 0; TUBEP.scrape.knock = 0;
    try { r[n + '0'] = lap('hover-racer', d); } finally { TUBEP.scrape.mu = mu; TUBEP.scrape.knock = knock; }
  }
  // (> 0.3 s, was > 3: with the weaker, sparser overcharge the centered driver is slower and presses the walls less, so 2 knocks cost about 0.6 s, not 4 s or more)
  assert.ok(r.c - r.c0 > 0.3, `centered: ${r.c0.toFixed(1)} free, ${r.c.toFixed(1)} with the cost`);
  assert.ok(r.e - r.e0 < (r.c - r.c0) / 2, `expert loses ${(r.e - r.e0).toFixed(1)} s, centered ${(r.c - r.c0).toFixed(1)} s`);
});
