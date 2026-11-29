// The galaxy map's knowledge of the stars: a system's profile (who holds
// it, how many live there, its minor factions and their influence, its
// worlds) the same every time, nothing for an empty system, and the
// factions' settled regions near a point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemProfile, regionsNear, fmtPopulation, bodiesOf } from '../src/space/atlas.js';
import { neighbors } from '../src/space/galaxy.js';
import { inhabited } from '../src/space/ports.js';

const s = fresh('atlas-tests'), seed = s.space.galaxySeed;
const near = neighbors(seed, s.space.pos, 25, data.space);

test('an inhabited system: its faction, government, people and minor factions, the same every time', () => {
  const st = near.find((x) => inhabited(seed, x));
  const a = systemProfile(seed, st.id, data.space), b = systemProfile(seed, st.id, data.space);
  assert.deepEqual(a, b);
  assert.ok(a.inhabited && a.allegiance && a.government && a.economy && a.security);
  assert.ok(a.population > 0);
  assert.ok(a.minor.length >= 2);
  assert.ok(Math.abs(a.minor.reduce((t, m) => t + m.influence, 0) - 100) < 0.5, 'influence adds to 100');
  assert.ok(a.minor[0].controlling && a.minor.slice(1).every((m) => m.influence <= a.minor[0].influence), 'the controlling faction holds the most');
  assert.equal(a.faction, a.minor[0].name);
});

test('an empty system: no faction, no one living there, but its worlds counted', () => {
  const st = near.find((x) => !inhabited(seed, x));
  const p = systemProfile(seed, st.id, data.space);
  assert.ok(!p.inhabited && !p.faction && p.population === 0 && !p.minor.length);
  assert.deepEqual(p.bodies, bodiesOf(seed, st.id, data.space));
  assert.ok(p.bodies.total >= 1);
});

test('the settled regions near a point, and populations written to be read', () => {
  const r = regionsNear(seed, [0, 0, 0], 3000);
  assert.ok(r.length > 3);
  for (const x of r) assert.ok(Math.hypot(...x.pos) - x.radius < 3000 && x.name);
  assert.equal(fmtPopulation(0), 'none');
  assert.equal(fmtPopulation(3400), '3,400');
  assert.equal(fmtPopulation(2.1e6), '2.1 million');
  assert.equal(fmtPopulation(4.6e9), '4.6 billion');
});
