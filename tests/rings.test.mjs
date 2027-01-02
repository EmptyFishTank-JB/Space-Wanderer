// Planetary rings: the band, its rocks (the same every time, thicker at a resource site), and the sites in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, advance } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { ringOf, ringAt, ringDensity, ringLocal, rocksNear, rockAt, sitesIn, sitesInSystem, INTENSITY } from '../src/flight/rings.js';
import { setDefaultRingVersion } from '../src/flight/ring-version.js'; setDefaultRingVersion(1); // (these tests pin ring version 1's solid rocks, rocksNear's own cells; version 2's (the field's) are tests/ring-field.test.mjs)

function ringed() {
  const s = fresh('rings-tests'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 60, data.space)]) {
    const sc = systemScene(seed, c.id, data.space, 3e6);
    const sites = sitesInSystem(sc);
    if (sites.length && ringOf(sc, sites[0].ring.body)) return { sc, sites, seed, id: c.id }; // (a planet's ring, not a belt's site: the Milky Way's nearer systems have belts)
  }
  throw new Error('no ringed world near');
}

test('a ringed world has its ring and resource sites in it, the same every time', () => {
  const { sc, sites, seed, id } = ringed();
  const b = sites[0].ring.body, ring = ringOf(sc, b);
  assert.ok(ring.inner > b.R && ring.outer > ring.inner);
  for (const st of sitesIn(sc, b)) {
    assert.ok(st.name.startsWith('Resource Extraction Site'));
    assert.ok(INTENSITY[st.intensity]);
    const L = ringLocal(ring, st.p);
    assert.ok(L.rr > ring.inner && L.rr < ring.outer && Math.abs(L.z) < 1e-6, 'in the ring\'s plane, within its band');
    assert.ok(ringDensity(ring, L.rr) > 0, 'where there are rocks');
    assert.ok(ringAt(sc, st.p), 'and ringAt knows it');
  }
  const again = sitesInSystem(systemScene(seed, id, data.space, 3e6));
  assert.deepEqual(again.map((x) => [x.id, x.intensity]), sites.map((x) => [x.id, x.intensity]));
  // no ring: nothing
  assert.equal(ringOf(sc, sc.star), null);
  assert.equal(ringDensity(ring, ring.inner * 0.9), 0);
  assert.equal(ringDensity(ring, ring.outer * 1.1), 0);
});

test('the rocks are the same rocks wherever you come at them from, and move with their world', () => {
  const { sc, sites } = ringed();
  const st = sites[0], ring = st.ring;
  const a = rocksNear(ring, st.p, 3, sites), b = rocksNear(ring, v3.add(st.p, v3.mul(ring.e1, 0.5)), 3, sites);
  assert.ok(a.length > 30, `${a.length} rocks within 3 km of the site`);
  const ids = new Set(b.map((k) => k.id));
  const shared = a.filter((k) => ids.has(k.id));
  assert.ok(shared.length > a.length / 3);
  for (const k of shared) { const o = b.find((x) => x.id === k.id); assert.ok(v3.len(v3.sub(o.p, k.p)) < 1e-9 && o.r === k.r); }
  for (const k of a) assert.ok(k.r > 0.01 && k.r < 0.4 && k.d <= 3);
  // the world moves along its orbit: the rocks go with it
  const before = rockAt(ring, a[0].l), c0 = ring.body.c.slice();
  advance(sc, 3e6 + 3600);
  const moved = v3.sub(ring.body.c, c0);
  assert.ok(v3.len(moved) > 1);
  assert.ok(v3.len(v3.sub(v3.sub(rockAt(ring, a[0].l), before), moved)) < 1e-6);
});

test('a resource site has more rocks round it than the ring elsewhere', () => {
  const { sites } = ringed();
  const st = sites[0], ring = st.ring;
  const at = rocksNear(ring, st.p, 3, sites).length;
  const plain = rocksNear(ring, st.p, 3, []).length;
  assert.ok(at > plain * 1.4, `${at} at the site, ${plain} without it`);
  // well above the ring, nothing
  assert.equal(rocksNear(ring, v3.add(st.p, v3.mul(ring.axis, 20)), 3, sites).length, 0);
});
