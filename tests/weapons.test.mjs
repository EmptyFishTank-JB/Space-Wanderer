// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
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

// ── kinetic weapons ──
import { WEAPONS, isKinetic, npcWeapon, stepRounds } from '../src/flight/weapons.js';
import { damage } from '../src/flight/combat.js';

test('kinetic rounds fly at their speed, strike what their path passes through, and are spent at their range', () => {
  const wp = WEAPONS.multicannon, foe = { id: 'foe' }, me = { id: 'me' };
  let rounds = [{ p: [0, 0, 0], v: [wp.speed, 0, 0], left: wp.range, owner: me }, { p: [0, 0, 0], v: [0, wp.speed, 0], left: wp.range, owner: me }];
  const hits = [], targets = () => [{ who: foe, p: [1, 0.005, 0], R: 0.01 }, { who: me, p: [0, 0, 0], R: 0.02 }];
  for (let t = 0; t < 0.5; t += 0.1) rounds = stepRounds(rounds, 0.1, targets, (r, who) => hits.push(who));
  assert.equal(hits.length, 0, 'not there yet (and never its own ship)');
  assert.ok(Math.abs(rounds[0].p[0] - 0.8) < 1e-9, 'it went 1.6 km/s');
  for (let t = 0; t < 3; t += 0.1) rounds = stepRounds(rounds, 0.1, targets, (r, who) => hits.push(who));
  assert.deepEqual(hits, [foe], 'the one on its line hits (passing through it between two steps)');
  assert.equal(rounds.length, 0, 'the other is spent past its range');
});

test('a kinetic hit is soft on a shield and hard on a hull, against a laser\'s', () => {
  const sc = { t: 0 }, mk = () => ({ shield: 1, hull: 1 });
  const a = mk(), b = mk(); damage(sc, a, 0.3); damage(sc, b, 0.3, null, { shield: WEAPONS.multicannon.shieldK, hull: WEAPONS.multicannon.hullK });
  assert.ok(b.shield > a.shield, 'less off the shield');
  const c = { shield: 0, hull: 1 }, d = { shield: 0, hull: 1 };
  damage(sc, c, 0.3); damage(sc, d, 0.3, null, { shield: WEAPONS.cannon.shieldK, hull: WEAPONS.cannon.hullK });
  assert.ok(1 - d.hull > (1 - c.hull) * 1.4, 'more off the hull');
  // what breaks through a shield carries on to the hull at the weapon's own rate
  const e = { shield: 0.05, hull: 1 }; damage(sc, e, 0.3, null, { shield: 0.5, hull: 1 });
  assert.equal(e.shield, 0); assert.ok(e.hull < 1);
});

test('the outfitter sells multi-cannons and cannons; some pirates carry them', () => {
  assert.ok(OUTFIT.laser.some((o) => o.id === 'multicannon') && OUTFIT.laser.some((o) => o.id === 'cannon'));
  assert.ok(isKinetic('multicannon') && isKinetic('cannon') && !isKinetic('pulse') && !isKinetic('beam'));
  assert.ok(WEAPONS.multicannon.range > WEAPONS.cannon.range && WEAPONS.multicannon.speed > WEAPONS.cannon.speed && WEAPONS.multicannon.rof > WEAPONS.cannon.rof * 10);
  const ws = Array.from({ length: 400 }, (_, i) => npcWeapon('pirate', `f:${i}`));
  const mc = ws.filter((w) => w === 'multicannon').length, cn = ws.filter((w) => w === 'cannon').length;
  assert.ok(mc > 100 && mc < 220 && cn > 25 && cn < 100, `${mc} ${cn}`);
  assert.equal(npcWeapon('pirate', 'f:7'), npcWeapon('pirate', 'f:7'), 'the same ship, the same guns');
  assert.equal(npcWeapon('patrol', 'f:7'), 'pulse');
});

// ── the hardpoints ──
import { hardpointStep, HP_DEPLOY_S } from '../src/flight/weapons.js';

test('the hardpoints take a moment to come out, and the warp drive or a pad takes them in', () => {
  let hp = { out: true, k: 0 };
  hp = hardpointStep(hp, HP_DEPLOY_S / 2, 'normal');
  assert.ok(hp.out && hp.k > 0.4 && hp.k < 0.6, 'half out');
  hp = hardpointStep(hp, HP_DEPLOY_S, 'normal');
  assert.equal(hp.k, 1, 'out: the guns can fire');
  for (const mode of ['charging', 'gravity', 'docked', 'landed']) {
    const h2 = hardpointStep({ out: true, k: 1 }, HP_DEPLOY_S / 4, mode);
    assert.equal(h2.out, false, mode); assert.ok(h2.k < 1, `${mode}: going in`);
  }
  assert.equal(hardpointStep({ out: false, k: 0.1 }, 1, 'normal').k, 0, 'in, and staying in');
});
