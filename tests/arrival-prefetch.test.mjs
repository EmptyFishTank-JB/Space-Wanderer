// Arrivals without a hitch, made ready ahead (docs/engine/arrival-hitch.md): what is about to be needed is prepared before the frame that needs it.
//   - the galaxy map, shut: its star field brought to the view it opens on and its settled stars' populations worked out a slice a frame (pilot/galaxy-map.js mapPrewarm),
//     round where you are, and during a jump's tunnel round where you are going; nothing while it is open
//   - a population is the profile's own number without the profile's economy (space/atlas.js systemPopulation): the same for every star
//   - every station the models pass is handed (a speck too, within preloadStation's range) goes to the card to be made ready (gpu-models.js planScene -> card.prefetchStation)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { systemProfile, systemPopulation } from '../src/space/atlas.js';
import { neighbors } from '../src/space/galaxy.js';
import { MW1_SEED } from '../src/space/world.js';
import { galaxyMapOps } from '../src/ui/pilot/galaxy-map.js';
import { ModelStore, planScene } from '../src/flight/gpu-models.js';

const space = JSON.parse(fs.readFileSync(new URL('../data/space.json', import.meta.url), 'utf8'));

test('arrival prefetch: a system\'s population alone is the same number as its whole profile\'s, settled or not', () => {
  const ns = neighbors(MW1_SEED, [12, -8, 3], 25, space);
  assert.ok(ns.length > 100);
  let settled = 0;
  for (const s of ns) {
    const full = (systemProfile(MW1_SEED, s.id, space) || { population: 0 }).population;
    assert.equal(systemPopulation(MW1_SEED, s.id, space), full, s.id);
    if (full > 0) settled++;
  }
  assert.ok(settled > 20, 'settled systems among them');
});

/** The map's functions on a stand-in pilot: the session's system, a jump (or none), the panel. */
function mapOps(sys, jump = null) {
  const pl = { data: { space }, storage: null, sound: { play() {} }, profile: {}, keys: new Set(), panel: null, session: { seed: MW1_SEED, scene: { sys }, jump } };
  return { pl, ops: galaxyMapOps(pl) };
}

test('arrival prefetch (map): shut, the map\'s field and populations are made a slice a frame until done; open, nothing; a jump\'s tunnel makes ready the destination', () => {
  const here = neighbors(MW1_SEED, [0, 0, 0], 10, space).find((s) => s.id !== 'real:sol') || { id: 'real:sol', pos: [0, 0, 0] };
  const { pl, ops } = mapOps({ id: here.id, pos: here.pos });
  const P = ops.mapPrewarm;
  pl.panel = { kind: 'galaxy' };
  P(1);
  assert.equal(P.state.key, '', 'nothing while the map is open');
  pl.panel = null;
  let frames = 0, worst = 0;
  while (!P.state.done && frames < 3000) { const t0 = performance.now(); P(1); worst = Math.max(worst, performance.now() - t0); frames++; }
  assert.ok(P.state.done, `done in ${frames} frames`);
  assert.ok(frames > 3, 'over several frames, not one');
  assert.equal(P.state.key, `${MW1_SEED}|${here.id}`);
  assert.ok(P.state.i > 50, `the populations of the stars it chose (${P.state.i})`);
  // (a slice is its ms plus what one star or one cube costs: far under a frame)
  assert.ok(worst < 60, `the longest slice ${worst.toFixed(1)} ms`);
  // done: nothing more until the place changes
  P(1); assert.equal(P.state.done, true);
  // into a jump's tunnel: the destination's neighborhood made ready instead
  const far = neighbors(MW1_SEED, here.pos, 14, space).find((s) => Math.hypot(...s.pos.map((v, i) => v - here.pos[i])) > 8);
  pl.session.jump = { kind: 'jump', toSystemId: far.id, to: far.pos };
  P(1);
  assert.equal(P.state.key, `${MW1_SEED}|${far.id}`, 'the destination');
  assert.equal(P.state.done, false);
  pl.session.jump = { kind: 'cross', toSystemId: far.id, to: far.pos };
  P(1);
  assert.equal(P.state.key, `${MW1_SEED}|${here.id}`, 'a gravity cross is not a jump\'s tunnel: here');
});

test('arrival prefetch (stations): every station the models pass is given goes to the card to be made ready, a speck too', () => {
  const store = new ModelStore(), asked = [];
  store.card = { prefetchStation: (st) => asked.push(st.id), readyMesh: () => true, wantMesh: () => {} };
  const st = (id, x) => ({ id, type: 'drum', c: [x, 0, 0], host: 'h', spin: 0, rate: 0, axis: [0, 0, 1] });
  planScene(store, { cam: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, t: 0 }, { view: { W: 320, H: 180, FOCAL: 200 }, stations: [st('near', 300), st('speck', 400)], models: [], M: {} });
  assert.deepEqual(asked, ['near', 'speck']);
  const bare = new ModelStore();
  assert.doesNotThrow(() => planScene(bare, { cam: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, t: 0 }, { view: { W: 320, H: 180, FOCAL: 200 }, stations: [st('x', 400)], models: [], M: {} }), 'no card (the processor\'s store): nothing asked');
});
