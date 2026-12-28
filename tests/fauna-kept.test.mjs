// The animals' models are kept to the last few worlds' (src/fauna/herd-warm.js READY_KEPT, docs/crash-memory/README.md): each living world has its own wild
// species, and their models were kept for the session, so a flight past many living worlds grew without end. One let go is made again the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene } from '../src/flight/world3d.js';
import { wildRoster } from '../src/fauna/wild.js';
import { loadFaunaNow, faunaModel, faunaKept, resetFaunaWarm, READY_KEPT } from '../src/fauna/herd-warm.js';
import { systemLeft } from '../src/render/resource-life.js';

const tamsin = systemScene(MW1_SEED, 'mw1:-1.0.0.11', data.space, 1e6).byId.pw;
const worldN = (k) => ({ ...tamsin, id: `soak-${k}`, seed: 1000 + k, b: { ...tamsin.b, authored: undefined, id: `soak-${k}` } });
const speciesOf = (w) => wildRoster(w, [90, 110, 70]).all;
const sig = (m) => m.levels.map((l) => l.length).join(',') + ':' + JSON.stringify(m.levels[m.levels.length - 1][0].pts);

test('past READY_KEPT species the least recently drawn go; the newest world\'s stay; one made again is the same', async () => {
  resetFaunaWarm();
  const worlds = Array.from({ length: Math.ceil(READY_KEPT / 4) + 3 }, (_, k) => worldN(k));
  const first = speciesOf(worlds[0]);
  await loadFaunaNow(first);
  const before = sig(faunaModel(first[0]));
  for (const w of worlds.slice(1)) { await loadFaunaNow(speciesOf(w)); assert.ok(faunaKept() <= READY_KEPT, `${faunaKept()} kept`); }
  for (const sp of speciesOf(worlds.at(-1))) assert.ok(faunaModel(sp), `${sp.id}: the last world's kept`);
  assert.equal(faunaModel(first[0]), null, 'the first world\'s let go');
  await loadFaunaNow(first);
  assert.equal(sig(faunaModel(first[0])), before, 'made again, the same model');
  resetFaunaWarm();
});

test('a species drawn every frame is kept while others come and go', async () => {
  resetFaunaWarm();
  const hold = speciesOf(worldN(50))[0];
  await loadFaunaNow([hold]);
  for (let k = 0; k < Math.ceil(READY_KEPT / 4) + 2; k++) { await loadFaunaNow(speciesOf(worldN(60 + k))); assert.ok(faunaModel(hold)); }
  systemLeft('a', 'b', null); // (no jobs under way: nothing to let go, nothing breaks)
  assert.ok(faunaModel(hold));
  resetFaunaWarm();
});
