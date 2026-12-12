// The galaxy map's search: the stars within reach of you, named, and the bookmarked ones wherever they are; matches
// best first (the name's start, then a word's, then anywhere), nearer first each way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchPool, searchSystems, SEARCH_KEYS } from '../src/space/search.js';
import { systemName } from '../src/space/galaxy.js';
import { MW1_SEED } from '../src/space/world.js'; // (the one galaxy: its seed, where these were 7, an old galaxy's)

const space = JSON.parse(readFileSync(new URL('../data/space.json', import.meta.url)));
const pool = searchPool(MW1_SEED, [0, 0, 0], space, 40);

test('the pool is the stars round you, each named as the map names it', () => {
  assert.ok(pool.length > 100);
  for (const s of pool.slice(0, 20)) assert.equal(s.name, systemName(MW1_SEED, s.id));
  assert.ok(pool.every((s) => s.dist <= 40 || String(s.id).startsWith('real:'))); // (the catalog's real stars are in the pool from anywhere)
});

test('a search finds a system by its name or its number, any case, the best matches first', () => {
  const s = pool[37], [word, num] = s.name.split(' ');
  assert.ok(searchSystems(pool, s.name.toUpperCase()).some((r) => r.id === s.id), 'its whole name');
  assert.ok(searchSystems(pool, num).some((r) => r.id === s.id), 'its number');
  const hits = searchSystems(pool, word.toLowerCase());
  assert.ok(hits.length && hits.every((r) => r.name.toLowerCase().includes(word.toLowerCase())));
  for (let i = 1; i < hits.length; i++) assert.ok(hits[i].dist >= hits[i - 1].dist, 'nearer first among equals');
  assert.deepEqual(searchSystems(pool, ''), []);
  assert.deepEqual(searchSystems(pool, 'qqqq'), []);
});

test('a bookmarked system is found wherever it is, and the controller has a key for every letter and digit', () => {
  const far = { id: 'far', pos: [900, 0, 0], name: 'Faraway 1' };
  const p2 = searchPool(MW1_SEED, [0, 0, 0], space, 20, [far]);
  const r = searchSystems(p2, 'faraway');
  assert.equal(r[0].id, 'far'); assert.equal(Math.round(r[0].dist), 900);
  const keys = SEARCH_KEYS.join('');
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 <') assert.ok(keys.includes(ch), ch);
});
