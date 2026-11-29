// The ship's guns on its hardpoints: where their muzzles are, and a beam from each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import { makeFighter, shoot } from '../src/flight/combat.js';
import { hardpoints, armament, muzzleAt } from '../src/flight/hardpoints.js';

const ship3d = JSON.parse(readFileSync(new URL('../data/ship3d.json', import.meta.url)));

test('the hardpoints are the layout\'s turrets, each muzzle out ahead of its turret', () => {
  const hp = hardpoints(ship3d), turrets = ship3d.modules.filter((m) => m.shape === 'turret');
  assert.equal(hp.length, turrets.length);
  for (const h of hp) {
    const t = turrets.find((m) => m.id === h.id);
    assert.ok(h.muzzle[0] > t.x, 'the barrels point forward');
    assert.equal(h.muzzle[1], t.y);
    assert.ok(t.mount === 'top' ? h.muzzle[2] > t.z[0] : h.muzzle[2] < t.z[1], 'above a top mount, below a belly one');
  }
  const A = armament(hp, { mining: true });
  assert.deepEqual(A.lasers.map((h) => h.id).sort(), ['hp_med_p', 'hp_med_s', 'hp_small_p', 'hp_small_s']);
  assert.equal(A.mining.id, 'hp_large_p');
  assert.equal(armament(hp).mining, null);
  assert.deepEqual(hardpoints(null).map((h) => h.id), hp.map((h) => h.id), 'the same without the layout to hand');
});

test('each gun fires from its own muzzle, straight along the nose, sharing the damage', () => {
  const s = fresh('hardpoint-tests');
  const sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6);
  const me = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  Object.assign(me, { cap: 1, dmgK: 1 });
  const w = { p: me.p, f: me.f, r: me.r, u: me.u };
  const muzzles = armament(hardpoints(ship3d)).lasers.map((h) => muzzleAt(w, h.muzzle));
  // a target 400 m dead ahead: every gun on it
  const t = makeFighter(sc, 'pirate', 'hp1', me, me.f, 0.4, v3.mul(me.f, -1));
  const shot = shoot(sc, me, [t], 0.1, muzzles);
  assert.equal(shot.beams.length, 4);
  shot.beams.forEach((b, i) => {
    assert.ok(v3.len(v3.sub(b.from, muzzles[i])) < 1e-12, 'from its muzzle');
    assert.ok(v3.len(v3.cross(v3.norm(v3.sub(b.to, b.from)), me.f)) < 1e-9, 'straight along the nose');
    assert.equal(b.hit, t);
  });
  const allHit = 1 - t.shield;
  // a small target close in, off to one side: only the guns on that side reach it, for their share
  const t2 = makeFighter(sc, 'pirate', 'hp2', me, v3.add(v3.mul(me.f, 0.09), v3.mul(me.r, 0.009)), v3.len(v3.add(v3.mul(me.f, 0.09), v3.mul(me.r, 0.009))), v3.mul(me.f, -1));
  t2.cls = { ...t2.cls }; t2.spec = { ...t2.spec, box: [3, 3, 3] };
  const shot2 = shoot(sc, me, [t2], 0.1, muzzles);
  const n = shot2.beams.filter((b) => b.hit).length;
  assert.ok(n > 0 && n < 4, `${n} of 4 guns on it`);
  assert.ok(Math.abs((1 - t2.shield) - (allHit * n) / 4) < 1e-9, 'its share of the damage');
});
