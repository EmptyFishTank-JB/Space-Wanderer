// Weapons: the HUD's aim marks in the picture's own pixels; mounts, turrets and the hull in the way; kinetic rounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpaceRenderer } from '../src/flight/render.js';

test('the HUD projects in the picture\'s own pixels, the middle of the screen at 160, 90', () => {
  const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const q = SpaceRenderer.projectPicture(cam, [100, 0, 0]);
  assert.ok(Math.abs(q.x - 160) < 1e-9 && Math.abs(q.y - 90) < 1e-9);
  const side = SpaceRenderer.projectPicture(cam, [100, 10, 5]);
  assert.ok(side.x > 160 && side.y < 90, 'right is right, up is up');
  assert.equal(SpaceRenderer.projectPicture(cam, [-1, 0, 0]), null, 'behind the eye');
});

// ── mounts: fixed, gimballed, turreted (after Elite's) ──
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import { makeFighter, shoot } from '../src/flight/combat.js';
import { MOUNTS, TURRET_MODES, angleOf, turnToward, clearOfHull, mountFace, lead } from '../src/flight/weapons.js';
import { OUTFIT, outfitK, newProfile } from '../src/flight/career.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';

test('each mount trades damage for reach: fixed all of it, gimballed four fifths within 18 degrees, turrets under half anywhere', () => {
  assert.equal(MOUNTS.fixed.dmg, 1); assert.equal(MOUNTS.fixed.cone, 0);
  assert.ok(MOUNTS.gimballed.dmg === 0.8 && Math.abs(MOUNTS.gimballed.cone - (18 * Math.PI) / 180) < 1e-9);
  assert.ok(MOUNTS.turret.dmg < 0.5 && MOUNTS.turret.cone >= Math.PI && MOUNTS.turret.turn < MOUNTS.gimballed.turn);
  assert.deepEqual(TURRET_MODES, ['target', 'atwill', 'auto', 'forward']);
  assert.deepEqual(OUTFIT.mount.map((o) => o.id), ['fixed', 'gimballed', 'turret']);
  const p = newProfile(); p.outfit = { mount: 'turret' };
  assert.equal(outfitK(p).mount, 'turret');
});

test('a turret slews at its own rate, and its hull blocks what\'s behind it', () => {
  const step = turnToward([1, 0, 0], [0, 1, 0], 0.3);
  assert.ok(Math.abs(angleOf([1, 0, 0], step) - 0.3) < 0.02, 'no faster than its rate');
  assert.deepEqual(turnToward([1, 0, 0], [1, 0.01, 0], 0.3).map((x) => +x.toFixed(4)), v3.norm([1, 0.01, 0]).map((x) => +x.toFixed(4)));
  // a dorsal turret on the survey ship: over the top and ahead, not down through the hull
  const T = SHIP_TYPES.kestrel, h = T.hardpoints[0];
  assert.ok(clearOfHull(h.muzzle, [0, 0, 1], T.spec.box, T.spec.boxC), 'up');
  assert.ok(clearOfHull(h.muzzle, [1, 0, 0], T.spec.box, T.spec.boxC), 'ahead');
  assert.ok(!clearOfHull(h.muzzle, [0, 0, -1], T.spec.box, T.spec.boxC), 'not down through the ship');
  assert.ok(!clearOfHull(h.muzzle, [-1, 0, 0], T.spec.box, T.spec.boxC), 'not back along it');
  // the face given (a turret on the belly) decides it where the hull's shape can't
  assert.ok(!clearOfHull([10, 8, -7], [0, 0, 1], [70, 31, 14], [3, 0, 4], mountFace({ mount: 'belly' })));
  assert.ok(clearOfHull([10, 8, -7], [0, 0, -1], [70, 31, 14], [3, 0, 4], mountFace({ mount: 'belly' })));
});

test('guns laid their own ways hit what each is laid on, for their mount\'s share, only the firing ones drawing power', () => {
  const s = fresh('weapons-tests'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 1e6);
  const me = makeCraft('ship', v3.mul([1, 0.3, 0], sc.star.R * 30), [0, 1, 0]);
  Object.assign(me, { shield: 1, hull: 1, cap: 1, lastHit: -99, dmgK: 1 });
  // off the nose by 10 degrees: a fixed gun misses it, one laid on it hits
  const off = v3.norm([Math.sin(0.17), Math.cos(0.17), 0]), foe = makeFighter(sc, 'pirate', 'g', me, off, 1.2, v3.mul(off, -1));
  const fixed = shoot(sc, me, [foe], 0.1, [me.p]);
  assert.equal(fixed.hit, null, 'down the nose it misses');
  me.cap = 1;
  const laid = shoot(sc, me, [foe], 0.1, [me.p], { dirs: [off], k: MOUNTS.gimballed.dmg });
  assert.equal(laid.hit, foe, 'laid on it, it hits');
  const after = foe.shield;
  // two of four guns firing: half the drain, and each gun's share (of four), times the mount's
  const f2 = makeFighter(sc, 'pirate', 'h', me, off, 1.2, v3.mul(off, -1));
  me.cap = 1; shoot(sc, me, [f2], 0.1, [me.p, me.p], { dirs: [off, off], of: 4, k: MOUNTS.turret.dmg });
  const drained = 1 - me.cap;
  me.cap = 1; shoot(sc, me, [], 0.1, [me.p, me.p, me.p, me.p], { of: 4 });
  assert.ok(Math.abs(drained - (1 - me.cap) / 2) < 1e-9, 'half the guns, half the draw');
  assert.ok(1 - f2.shield < 1 - after, 'two turrets of four do less than a gimballed gun alone');
});

test('a slow round is aimed where the target will be', () => {
  const p = lead([0, 0, 0], [1, 0, 0], [0, 0.4, 0], 1.6), t = v3.len(p) / 1.6;
  assert.ok(Math.abs(p[1] - 0.4 * t) < 1e-6, 'it gets there when the target does');
  assert.deepEqual(lead([0, 0, 0], [1, 0, 0], [0, 0.4, 0], 0), [1, 0, 0], 'a laser aims at it');
});
