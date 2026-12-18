// Combat zones: where a system's factions are at war, the zones near its worlds, and the tally that ends a battle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { neighbors } from '../src/space/galaxy.js';
import { systemProfile } from '../src/space/atlas.js';
import { warIn, zonesIn, newFight, shipLost, CZ } from '../src/flight/conflict.js';

test('combat zones only where two factions are at war, near the system\'s worlds, the same every visit', () => {
  const s = fresh('conflict-tests'), seed = s.space.galaxySeed;
  let war = 0, peace = 0;
  for (const c of neighbors(seed, s.space.pos, 50, data.space).slice(0, 150)) {
    const P = systemProfile(seed, c.id, data.space), w = warIn(seed, c.id, data.space);
    const fighting = P.inhabited && P.minor.some((m) => m.state === 'War' || m.state === 'Civil Unrest' || m.state === 'Civil War'); // (the state is now 'Civil Unrest', and a Civil War is a war too: the State map mode)
    assert.equal(!!w, fighting && P.minor.length >= 2, c.id);
    const sc = systemScene(seed, c.id, data.space, 3e6), zones = zonesIn(sc, seed, data.space);
    if (!w) { assert.equal(zones.length, 0); peace++; continue; }
    war++;
    assert.notEqual(w.a, w.b);
    for (const z of zones) {
      assert.ok(CZ[z.intensity] && z.a === w.a && z.b === w.b);
      assert.match(z.name, /Zone \[(Low|Medium|High) Intensity\]/);
      const b = sc.byId[z.bodyId];
      assert.ok(v3.len(v3.sub(z.p, b.c)) > b.R * 2.5, 'off the world, not in it');
    }
    assert.deepEqual(zonesIn(systemScene(seed, c.id, data.space, 3e6), seed, data.space).map((z) => [z.id, z.intensity]), zones.map((z) => [z.id, z.intensity]));
  }
  assert.ok(war > 0 && peace > 0, `${war} at war, ${peace} at peace`);
});

test('a battle ends when one side has lost enough ships; after that, nothing more counts', () => {
  const f = newFight(), lose = CZ.Low.lose;
  for (let i = 0; i < lose - 1; i++) assert.equal(shipLost(f, 'a', 'Low'), null);
  assert.equal(shipLost(f, 'b', 'Low'), null);
  assert.equal(shipLost(f, 'a', 'Low'), 'b', 'a broke: b wins');
  assert.equal(f.over, 'b');
  assert.equal(shipLost(f, 'b', 'Low'), null);
  assert.deepEqual(f.lost, { a: lose, b: 1 });
  assert.ok(CZ.High.lose > CZ.Low.lose && CZ.High.bond > CZ.Low.bond);
});
