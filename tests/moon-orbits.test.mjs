// Moons go round their worlds in tilted planes (world3d.js): near their world's equator, where its rings are, each a
// few degrees off it; at the distance and the angle along it the system gives (system.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, advance, orbitOffset, v3 } from '../src/flight/world3d.js';
import { KM_PER_LS } from '../src/space/system.js';
import { neighbors } from '../src/space/galaxy.js';

function withMoons() {
  const s = fresh('moon-orbit-tests'), seed = s.space.galaxySeed;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 200, data.space)]) {
    const sc = systemScene(seed, c.id, data.space, 5e6);
    if (sc.bodies.filter((b) => b.orbit).length >= 3) return sc;
  }
  throw new Error('no moons near');
}

test('a moon keeps its distance from its world, in a plane a few degrees off the world\'s equator, and moves along it', () => {
  const sc = withMoons();
  let tilted = 0;
  for (const m of sc.bodies.filter((b) => b.orbit)) {
    const P = sc.byId[m.b.parent], off = v3.sub(m.c, P.c), a = m.b.a * KM_PER_LS;
    assert.ok(Math.abs(v3.len(off) - a) < a * 1e-6, `${m.name} at its distance`);
    assert.ok(Math.abs(v3.dot(v3.norm(off), m.orbit.n)) < 1e-6, `${m.name} in its plane`);
    assert.ok(Math.abs(Math.acos(Math.min(1, v3.dot(m.orbit.n, P.axis)))) <= 0.061, `${m.name} within 3.5 degrees of the equator`);
    if (Math.abs(off[2]) > a * 0.01) tilted++;
    // where it is now is where its orbit says
    assert.ok(v3.len(v3.sub(off, orbitOffset(m, sc.mt))) < 1e-6 * a);
  }
  assert.ok(tilted > 0, 'some leave the system plane');
  // a while on, each has moved on along its orbit, still at its distance
  const before = new Map(sc.bodies.filter((b) => b.orbit).map((m) => [m.id, v3.sub(m.c, sc.byId[m.b.parent].c)]));
  advance(sc, sc.mt + 3600 * 6);
  for (const m of sc.bodies.filter((b) => b.orbit)) {
    const off = v3.sub(m.c, sc.byId[m.b.parent].c);
    assert.ok(v3.len(v3.sub(off, before.get(m.id))) > 1, `${m.name} moved`);
    assert.ok(Math.abs(v3.len(off) - m.b.a * KM_PER_LS) < m.b.a * KM_PER_LS * 1e-6);
  }
});
