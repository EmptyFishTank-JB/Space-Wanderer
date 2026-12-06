// The galaxy map's search in the Milky Way: every real star the catalog has, found by its name however far away it is
// (Betelgeuse, Deneb, Sagittarius A*), as well as the stars round you; the old galaxy's search as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { searchPool, searchSystems } from '../src/space/search.js';
import { MW1_SEED } from '../src/space/world.js';
import { CATALOG, MW } from '../src/space/milkyway.js';

test('every catalog star is in the pool from anywhere, found by its name, at its own distance', () => {
  const here = [60, -40, 5], pool = searchPool(MW1_SEED, here, data.space, 25);
  for (const s of CATALOG) assert.ok(pool.some((p) => p.id === `real:${s.key}`), s.name);
  const ids = pool.map((p) => p.id);
  assert.equal(ids.length, new Set(ids).size, 'each once');
  for (const [q, key] of [['betelgeuse', 'betelgeuse'], ['DENEB', 'deneb'], ['sagittarius', 'sagittarius-a'], ['Zeta', 'zeta-2-reticuli']]) {
    const r = searchSystems(pool, q)[0];
    assert.equal(r.id, `real:${key}`, q);
  }
  const sgr = searchSystems(pool, 'sagittarius')[0];
  assert.deepEqual(sgr.pos, MW.core);
  assert.ok(Math.abs(sgr.dist - Math.hypot(MW.core[0] - here[0], here[1], here[2] - 0)) < 1e-6);
});

test('the old galaxy\'s search has no real stars in it', () => {
  const pool = searchPool(7, [0, 0, 0], data.space, 20);
  assert.ok(pool.length > 0);
  assert.ok(pool.every((p) => !String(p.id).startsWith('real:')));
});
