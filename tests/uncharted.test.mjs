// A system starts uncharted: the system map's tree holds only the worlds found (and any with a port on or round it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { systemTree } from '../src/flight/sysmap.js';

test('the tree leaves out worlds not found yet, but never one with a port', () => {
  const s = fresh('uncharted'), seed = s.space.galaxySeed, sc = systemScene(seed, s.space.systemId, data.space, 1e6);
  const all = systemTree(sc).items.filter((i) => i.kind === 'planet' || i.kind === 'moon');
  const none = systemTree(sc, () => false).items.filter((i) => i.kind === 'planet' || i.kind === 'moon');
  assert.ok(all.length > none.length, 'fewer worlds when none is found');
  const ported = new Set([...(sc.stations || []).map((st) => st.host), ...sc.bases.map((b) => b.bodyId)]);
  for (const i of none) assert.ok(ported.has(i.b.id), `${i.name} kept: it has a port`);
  const one = all[0];
  assert.ok(systemTree(sc, (b) => b.id === one.b.id).items.some((i) => i.id === one.id));
});
