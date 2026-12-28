// The generated plants' pools are kept to a few worlds (src/flight/flora-gen.js POOLS_KEPT, docs/crash-memory/README.md): a flight past many alien worlds kept
// every world's own set before. The Earth-like set, shared by every such world, is never let go; a pool made again is the same, byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { genPool, genPoolCount, dropGenPools, POOLS_KEPT, GEN_SPECIES, alienSpecies } from '../src/flight/flora-gen.js';

test('pools past POOLS_KEPT go, the least recently asked first, the Earth-like one kept', () => {
  dropGenPools();
  const earth = genPool('earth', GEN_SPECIES);
  for (let s = 1; s <= POOLS_KEPT + 2; s++) assert.ok(genPool(`alien:${s}`, alienSpecies(s)));
  assert.equal(genPoolCount(), POOLS_KEPT);
  assert.equal(genPool('earth', GEN_SPECIES), earth, 'the Earth-like pool is the same object: never let go');
  // the first alien pools are gone: made again, they are the same as before
  const again = genPool('alien:1', alienSpecies(1)), fresh = (() => { dropGenPools(); return genPool('alien:1', alienSpecies(1)); })();
  assert.deepEqual(Buffer.from(again.pack.vertex.buffer), Buffer.from(fresh.pack.vertex.buffer));
  assert.deepEqual([...again.pack.index], [...fresh.pack.index]);
  dropGenPools();
});

test('a pool being made in slices is not let go while it is asked for', () => {
  dropGenPools();
  let done = null;
  for (let k = 0; k < 2000 && !done; k++) { done = genPool('alien:77', alienSpecies(77), 1); if (!done) for (let s = 1; s <= POOLS_KEPT - 2; s++) genPool(`alien:${s}`, alienSpecies(s)); }
  assert.ok(done, 'finished, though other pools were asked for between its slices');
  dropGenPools();
});
