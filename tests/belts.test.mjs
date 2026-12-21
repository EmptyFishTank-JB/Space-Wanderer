// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Asteroid belts to go to (belts.js): clusters along each belt, fixed for the system; rocks in them as in a ring's;
// resource sites in some; a cluster found by ringAt, so gravity drive drops out at it and the rocks are solid there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { KM_PER_LS } from '../src/space/system.js';
import { beltsOf, beltClusters, nearestCluster, CLUSTER_KM } from '../src/flight/belts.js';
import { ringAt, rocksNear, sitesInSystem } from '../src/flight/rings.js';

const withBelts = () => {
  const s = fresh('belts-a'), seed = s.space.galaxySeed;
  for (const c of neighbors(seed, s.space.pos, 80, data.space)) { const sc = systemScene(seed, c.id, data.space, 0); if (beltsOf(sc).length) return { sc, seed, id: c.id }; }
  throw new Error('no system with a belt near');
};

test('each belt has clusters along it, the same each time', () => {
  const { sc, seed, id } = withBelts(), cl = beltClusters(sc);
  for (const b of beltsOf(sc)) {
    const mine = cl.filter((c) => c.belt.id === b.id);
    assert.ok(mine.length >= 4 && mine.length <= 7);
    for (const c of mine) assert.ok(Math.abs(Math.hypot(c.p[0], c.p[1]) / (b.a * KM_PER_LS) - 1) < 0.04, 'on the belt');
  }
  const again = beltClusters(systemScene(seed, id, data.space, 999));
  assert.deepEqual(again.map((c) => c.p), cl.map((c) => c.p));
});

test('in a cluster: rocks round you, thinning to its edge; found as a ring is', () => {
  const { sc } = withBelts(), c = beltClusters(sc)[0];
  const at = ringAt(sc, c.p, 8);
  assert.ok(at && at.ring === c.ring);
  const mid = rocksNear(c.ring, c.p, 5.5).length, edge = rocksNear(c.ring, v3.add(c.p, [CLUSTER_KM - 4, 0, 0]), 5.5).length;
  assert.ok(mid > 100 && mid > 2 * edge, `${mid} in the middle, ${edge} at the edge`);
  assert.equal(ringAt(sc, v3.add(c.p, [CLUSTER_KM + 200, 0, 0]), 8), null, 'outside it: nothing');
  const near = nearestCluster(sc, c.belt.id, v3.add(c.p, [10, 0, 0]));
  assert.equal(near.id, c.id);
});

test('some clusters have a resource extraction site, among the system\'s sites', () => {
  let found = 0;
  const s = fresh('belts-b'), seed = s.space.galaxySeed;
  for (const c of neighbors(seed, s.space.pos, 120, data.space)) {
    const sc = systemScene(seed, c.id, data.space, 0), sites = sitesInSystem(sc);
    for (const cl of beltClusters(sc).filter((x) => x.site)) { assert.ok(sites.includes(cl.site)); assert.ok(v3.len(v3.sub(cl.site.p, cl.p)) < CLUSTER_KM); found++; }
  }
  assert.ok(found > 0);
});
