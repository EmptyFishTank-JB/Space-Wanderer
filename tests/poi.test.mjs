// Points of interest: a few to a system, the same every time, each off a world, with what's to scoop at them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { poisIn, poiLoot, satelliteMesh } from '../src/flight/poi.js';

test('a system has its points of interest, seeded, off its worlds, with loot where there should be', () => {
  const s = fresh('poi-a'), seed = s.space.galaxySeed, sc = systemScene(seed, s.space.systemId, data.space, 1e6);
  const a = poisIn(sc, seed), b = poisIn(sc, seed);
  assert.ok(a.length >= 2 && a.length <= 4);
  assert.deepEqual(a.map((q) => [q.id, q.kind, q.name]), b.map((q) => [q.id, q.kind, q.name]));
  for (const q of a) {
    const w = sc.byId[q.body];
    assert.ok(w && v3.len(v3.sub(q.p, w.c)) > w.R * 1.5, 'clear of its world');
    const L = poiLoot(q);
    if (q.kind === 'pod') assert.equal(L[0].name, 'Occupied escape pod');
    if (q.kind === 'debris' || q.kind === 'sos') assert.ok(L.length >= 2);
    if (q.kind === 'satellite') assert.equal(L.length, 0);
  }
  assert.ok(satelliteMesh().length > 20);
});
