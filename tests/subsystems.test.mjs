// Subsystem targeting: the five a ship has (drives, power plant, shield generator, weapons, sensors), cycled with a ship
// targeted; a hit's where it enters the hull deciding which it's near; the one picked taking it hard; what a damaged one
// does (slower, weaker recharge, fewer shots); and how the other ship reacts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, worldOf } from '../src/flight/craft.js';
import { makeFighter, shoot, damage, recover, aiInput } from '../src/flight/combat.js';
import { SUBS, SUB_IDS, cycleSub, subView, newSub, hasSubs, integrity, entryPoint, rayLocal, faceDist, subHit, driveK, powerK, weaponDuty, applyDrives, GONE } from '../src/flight/subsys.js';

const sc0 = () => { const s = fresh('subsys-tests'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6); };
function setup() {
  const sc = sc0(), me = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  Object.assign(me, { cap: 1, dmgK: 1 });
  const t = makeFighter(sc, 'pirate', 'sub1', me, me.f, 0.4, me.f); // 400 m ahead, its nose pointing away: you're astern of it
  t.shield = 0; // (the shield's down: a subsystem is reached)
  return { sc, me, t };
}
/** A shot at the target from a side of it (its own frame: x nose, y starboard, z up), 300 m out, aimed at its middle. */
function shotFrom(sc, t, side) {
  const w = worldOf(sc, t), d = v3.norm(side), off = v3.add(v3.add(v3.mul(w.f, d[0]), v3.mul(w.r, d[1])), v3.mul(w.u, d[2]));
  return { from: v3.add(w.p, v3.mul(off, 0.3)), dir: v3.mul(off, -1) };
}

test('the five subsystems; cycling goes round them and the hull as a whole, either way', () => {
  assert.deepEqual(SUB_IDS, ['drives', 'power', 'shields', 'weapons', 'sensors']);
  assert.ok(SUBS.every((s) => s.name && s.short && s.at.length === 3 && s.faces.length >= 1 && s.text));
  let i = -1; const seen = [];
  for (let k = 0; k < 6; k++) { i = cycleSub(i, 1); seen.push(i); }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, -1], 'next: each, then none');
  i = -1; const back = [];
  for (let k = 0; k < 6; k++) { i = cycleSub(i, -1); back.push(i); }
  assert.deepEqual(back, [4, 3, 2, 1, 0, -1], 'previous: the other way');
  assert.deepEqual(newSub(), { drives: 1, power: 1, shields: 1, weapons: 1, sensors: 1 });
});

test('a hit is near the subsystem on its side of the hull: drives astern, sensors at the nose, shields above, weapons below, power at the flanks', () => {
  const { sc, t } = setup();
  assert.ok(hasSubs(t));
  const near = (side) => { const s = shotFrom(sc, t, side), E = entryPoint(rayLocal(sc, t, s.from, s.dir)); return SUBS.map((S) => [S.id, faceDist(E, S)]).sort((a, b) => a[1] - b[1])[0][0]; };
  assert.equal(near([-1, 0, 0]), 'drives');
  assert.equal(near([1, 0, 0.1]), 'sensors');
  assert.equal(near([0.1, 0, 1]), 'shields');
  assert.equal(near([0.5, 0, -1]), 'weapons');
  assert.equal(near([-0.25, 1, 0]), 'power');
  assert.equal(near([-0.25, -1, 0]), 'power');
});

test('the subsystem picked takes the hit hard, the others a little; nothing without the shield down', () => {
  const { sc, t } = setup();
  const astern = shotFrom(sc, t, [-1, 0, 0]);
  // picked: drives, from astern
  const a = setup(), sa = shotFrom(a.sc, a.t, [-1, 0, 0]);
  const hull0 = a.t.hull;
  damage(a.sc, a.t, 0.2, null, null, { sel: 'drives', ...sa });
  assert.ok(a.t.hull < hull0, 'the hull took it as ever');
  const lost = hull0 - a.t.hull, drivesLost = 1 - integrity(a.t, 'drives');
  assert.ok(drivesLost > lost * 2, `the drives took ${drivesLost.toFixed(3)} of a ${lost.toFixed(3)} hull loss`);
  assert.equal(integrity(a.t, 'sensors'), 1, 'the nose is far from astern');
  // not picked: only the collateral, far less
  const b = setup(), sb = shotFrom(b.sc, b.t, [-1, 0, 0]);
  damage(b.sc, b.t, 0.2, null, null, { sel: null, ...sb });
  assert.ok(1 - integrity(b.t, 'drives') < drivesLost / 4 && 1 - integrity(b.t, 'drives') > 0, 'worn a little, not picked');
  // picked, but from the wrong side: the nose's the sensors', not the drives'
  const c = setup(), sc2 = shotFrom(c.sc, c.t, [1, 0, 0.1]);
  damage(c.sc, c.t, 0.2, null, null, { sel: 'drives', ...sc2 });
  assert.equal(integrity(c.t, 'drives'), 1, 'it has to be on the drives\' side');
  assert.ok(integrity(c.t, 'sensors') < 1, 'the sensors, by the nose, wore instead');
  // shielded: the shield takes it, no subsystem is touched
  const d = setup(); d.t.shield = 1;
  damage(d.sc, d.t, 0.05, null, null, { sel: 'drives', ...shotFrom(d.sc, d.t, [-1, 0, 0]) });
  assert.equal(d.t.sub, undefined, 'nothing reached');
  assert.ok(astern.dir);
});

test('shoot(): the guns lay their hits on the picked subsystem of the target they are on; a destroyed one is noted', () => {
  const { sc, me, t } = setup();
  const sel = { target: t.id, part: 'drives' };
  for (let i = 0; i < 40 && integrity(t, 'drives') > 0; i++) { t.shield = 0; shoot(sc, { ...me, cap: 1, dmgK: 1 }, [t], 0.1, null, { sub: sel }); }
  assert.equal(integrity(t, 'drives'), 0, 'shot away');
  assert.deepEqual(t.subNote, { id: 'drives', state: 'destroyed' });
  assert.ok(t.hull > 0 && !t.dead, 'the ship still lives');
  assert.equal(integrity(t, 'sensors'), 1);
  // a different target picked than the one hit: no pick applies
  const u = setup();
  for (let i = 0; i < 40; i++) { u.t.shield = 0; shoot(u.sc, { ...u.me, cap: 1, dmgK: 1 }, [u.t], 0.1, null, { sub: { target: 'f:other', part: 'drives' } }); }
  assert.ok(integrity(u.t, 'drives') > 0, 'worn by collateral only');
});

test('the power plant gone is the ship gone', () => {
  const { sc, t } = setup();
  const s = shotFrom(sc, t, [-0.25, 1, 0]);
  for (let i = 0; i < 80 && !t.dead; i++) damage(sc, t, 0.05, null, null, { sel: 'power', ...s });
  assert.equal(integrity(t, 'power'), 0);
  assert.equal(t.hull, 0); assert.ok(t.dead);
});

test('damaged subsystems do their harm: slow drives, slow recharge, shields that stay down, fewer shots', () => {
  const { sc, t } = setup();
  const full = applyDrives(t), vmax = full.vmax;
  t.sub = newSub(); t.sub.drives = 0.5;
  const half = applyDrives(t);
  assert.ok(half.vmax < vmax * 0.8 && half.vmax > vmax * 0.5 && half.accel < full.accel && half.rates[0] < full.rates[0]);
  t.sub.drives = 0; assert.ok(applyDrives(t).vmax < vmax * 0.15, 'barely moves');
  t.sub.drives = 1; assert.equal(applyDrives(t).vmax, vmax, 'repaired: back to its own'); assert.equal(driveK(t), 1);
  // the capacitor and the shield
  const a = { ...t, cap: 0, shield: 0.3, lastHit: -999, sub: newSub(), pips: [4, 4, 4] }, b = { ...a, sub: { ...newSub(), power: 0.2, shields: 0.2 } };
  sc.t = 1e6;
  recover(sc, a, 1); recover(sc, b, 1);
  assert.ok(b.cap < a.cap && b.shield < a.shield, 'both come back slower');
  const c = { ...a, shield: 0.3, sub: { ...newSub(), shields: 0 } };
  for (let i = 0; i < 50; i++) recover(sc, c, 1);
  assert.equal(c.shield, 0, 'a generator shot away: no shields, ever');
  assert.ok(powerK({ sub: { power: 0 } }) > 0 && weaponDuty({ sub: { weapons: 0 } }) === 0 && weaponDuty({ sub: { weapons: 0.5 } }) < 1);
});

/** How many of n AI steps (a ship lined up on you, in range) say fire. */
function fireCount(c, me, sc, n = 200) {
  const g = worldOf(sc, me);
  let k = 0;
  for (let i = 0; i < n; i++) { const r = aiInput(sc, c, me, 0.05); if (r.fire) k++; void g; }
  return k;
}
test('NPCs react: damaged weapons fire less, gone ones break off; drives gone and it can only yield; a picked subsystem makes it jink', () => {
  const mk = () => {
    const sc = sc0(), me = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
    // a pirate 400 m ahead of you, nose on you
    const t = makeFighter(sc, 'pirate', 'ai1', me, me.f, 0.4, v3.mul(me.f, -1));
    t.cap = 1; t.ai.state = 'attack'; t.ai.skill = 1;
    return { sc, me, t };
  };
  const base = mk(), n0 = fireCount(base.t, base.me, base.sc);
  assert.ok(n0 > 150, `lined up and in range it fires nearly always (${n0})`);
  const hurt = mk(); hurt.t.sub = { ...newSub(), weapons: 0.3 };
  const n1 = fireCount(hurt.t, hurt.me, hurt.sc);
  assert.ok(n1 < n0 * 0.75 && n1 > 0, `damaged weapons: ${n1} of ${n0}`);
  const gone = mk(); gone.t.sub = { ...newSub(), weapons: 0 };
  assert.equal(fireCount(gone.t, gone.me, gone.sc), 0, 'weapons gone: no shots');
  assert.equal(gone.t.ai.state, 'flee', 'and it breaks off');
  // drives gone as well: nowhere to run, it yields (stops, says so)
  gone.t.sub.drives = 0;
  const r = aiInput(gone.sc, gone.t, gone.me, 0.05);
  assert.equal(gone.t.surrendered, true); assert.equal(r.fire, false); assert.equal(gone.t.throttle, 0);
  assert.deepEqual(r.input, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 });
  // a trader with its drives gone yields too, without a fight
  const tr = mk(); tr.t.role = 'trader'; tr.t.sub = { ...newSub(), drives: 0 };
  aiInput(tr.sc, tr.t, tr.me, 0.05); assert.equal(tr.t.surrendered, true);
  // a subsystem picked out on it: it jinks (its yaw moves about where it'd otherwise hold)
  const yaws = (aimed) => { const m = mk(); const out = []; for (let i = 0; i < 40; i++) { if (aimed) m.t.aimedUntil = m.sc.t + 5; out.push(aiInput(m.sc, m.t, m.me, 0.05).input.yaw); } return out; };
  const spread = (a) => Math.max(...a) - Math.min(...a);
  assert.ok(spread(yaws(true)) > spread(yaws(false)) + 0.3, 'jinking');
  // worse sensors, worse aim: with them shot to bits it only fires when it's lined up far more squarely
  const off = (sensors) => { const m = mk(); m.t.sub = { ...newSub(), sensors }; const w = worldOf(m.sc, m.t); m.t.f = v3.norm(v3.add(w.f, v3.mul(w.r, 0.05))); m.t.cap = 1; return fireCount(m.t, m.me, m.sc, 1); };
  assert.ok(GONE > 0 && off(1) >= off(0), 'damaged sensors never fire more readily');
});

test('the target as shown: the five with their integrity, the one picked marked', () => {
  const { t } = setup();
  t.sub = { ...newSub(), drives: 0.4, weapons: 0 };
  const v = subView(t, 'drives');
  assert.equal(v.sel, 'drives'); assert.equal(v.name, 'Drives'); assert.equal(v.integ, 0.4); assert.deepEqual(v.at, SUBS[0].at);
  assert.deepEqual(v.list.map((x) => [x.id, x.integ, x.sel]), [['drives', 0.4, true], ['power', 1, false], ['shields', 1, false], ['weapons', 0, false], ['sensors', 1, false]]);
  assert.equal(subView(t, null).sel, null);
  assert.equal(subView(t, null).at, null);
  // the player's own ship has none, and the rest of the craft aren't hurt this way
  assert.equal(hasSubs({ kind: 'ship', cls: null }), false);
  assert.equal(subHit(sc0(), { kind: 'ship', hull: 1 }, 0.1, { sel: 'drives', from: [0, 0, 0], dir: [1, 0, 0] }), null);
});
